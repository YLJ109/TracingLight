// Seed-only production browser regression with objective questions, no model requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { smoke } = require('./desktop-smoke.cjs');

let stage = 'setup';
const endpoint = '/api/teacher/grading-jobs';
async function prepare(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(file));
  try {
    const question = db.exec("SELECT id FROM question WHERE course_id=1 AND question_type='single_choice' LIMIT 1")[0].values[0][0];
    for (const id of [777,778]) {
      db.run(`INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
        VALUES(?,1,1,'进度验收',?,'published','2020-01-01','2099-01-01')`,[id,JSON.stringify([question])]);
      for (const student of id === 777 ? [3,4,5] : [6]) {
        db.run(`INSERT INTO answer(assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at)
          VALUES(?,?,?,'A',1,CURRENT_TIMESTAMP)`,[id,student,question]);
      }
    }
    fs.writeFileSync(file, db.export());
  } finally { db.close(); }
}

smoke(async ({browser,baseURL,loginRole}) => {
  const errors = [];
  const page = await loginRole(browser, baseURL, 'teacher', errors);
  let submissions = 0;
  let polls = 0;
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname !== endpoint) return;
    if (request.method() === 'POST') submissions++;
    if (url.searchParams.has('id') && !url.searchParams.has('stream')) polls++;
  });
  const button = name => page.getByRole('button', {name,exact:true});
  const submit = async id => {
    await page.goto('/teacher/assignments/' + id);
    await button('AI 一键批改').click();
    await button('确认批改').click();
  };
  stage = 'stream starts';
  const streamed = page.waitForResponse(r => r.url().includes(endpoint+'?id=') && r.headers()['content-type']?.includes('text/event-stream'));
  await submit(777);
  assert.equal((await streamed).status(),200);
  await page.getByText(/剩余 [123] 项批改/).waitFor();
  stage = 'resume on reload';
  await page.reload();
  await page.getByText(/剩余 [123] 项批改/).waitFor();
  await page.getByRole('button', {name:'AI 一键批改', exact:true, disabled:true}).waitFor();
  assert.equal(submissions,1);
  assert.equal(polls,0);
  stage = 'read only fallback';
  await page.route('**/grading-jobs?id=*&stream=1', route => route.abort());
  await submit(778);
  await page.getByRole('button', {name:'AI 一键批改', exact:true, disabled:true}).waitFor();
  assert.ok(polls > 0);
  assert.equal(submissions,2);
  assert.deepEqual(errors,[]);
  console.log('SSE class progress, reload recovery, read-only fallback and single submission OK');
}, prepare).catch(error => {
  console.error(stage,error.name,error.stack?.split('\n').find(line=>line.includes('grading-progress-smoke.cjs')));
  process.exitCode=1;
});
