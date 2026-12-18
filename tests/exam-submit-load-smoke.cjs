// Run after pnpm build. Uses the private SQL.js seed and disabled external providers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { smoke } = require('./desktop-smoke.cjs');
const { DEMO_STUDENTS, demoPassword } = require('../src/lib/demo-accounts.ts');

const { setTimeout: delay } = require('node:timers/promises');
function setting(name, fallback, min, max) {
  const value = Number(process.env[name] ?? fallback);
  assert.ok(Number.isInteger(value) && value >= min && value <= max, name + ' outside allowed range');
  return value;
}
const studentsPerClass = setting('TL_EXAM_LOAD_STUDENTS_PER_CLASS', 10, 10, 100);
const waves = setting('TL_EXAM_LOAD_DRAFT_WAVES', 3, 1, 120);
const intervalMs = setting('TL_EXAM_LOAD_INTERVAL_MS', 1000, 0, 60000);
const accounts = DEMO_STUDENTS.map(({ username }) => ({ username, password: demoPassword(username) }));
const paperSize = 50;
const exams = [];
const endpoint = exam => '/api/student/exams/' + exam.id;
async function readDb(file) {
  const SQL = await require('sql.js')();
  return new SQL.Database(fs.readFileSync(file));
}

async function prepare(file) {
  const db = await readDb(file);
  try {
    const secondClass = db.exec("SELECT class_id FROM user WHERE role='student' GROUP BY class_id HAVING COUNT(*)>=10 ORDER BY class_id DESC LIMIT 1")[0].values[0][0];
    const source = db.exec('SELECT course_id FROM exam WHERE id=1')[0].values[0][0];
    const sourceClass = db.exec('SELECT class_id FROM course WHERE id=?',[source])[0].values[0][0];
    assert.notEqual(secondClass,sourceClass);
    // Existing demo courses are all in the first class. Add a separate course,
    // paper and roster to the temporary fixture for the second class.
    const clone = (table, sourceId, overrides) => {
      const columns = db.exec('PRAGMA table_info('+table+')')[0].values.map(r=>r[1]).filter(column=>column!=='id');
      db.run('INSERT INTO '+table+'('+columns.join(',')+') SELECT '+columns.map(column=>Object.hasOwn(overrides,column)?'?':column).join(',')+' FROM '+table+' WHERE id=?',
        [...columns.filter(column=>Object.hasOwn(overrides,column)).map(column=>overrides[column]),sourceId]);
      return db.exec('SELECT last_insert_rowid()')[0].values[0][0];
    };
    const course = clone('course',source,{class_id:secondClass});
    const originals = db.exec(`SELECT id,knowledge_point_id FROM question WHERE course_id=? AND is_active=1
      AND question_type IN ('single_choice','multi_choice','true_false') ORDER BY id LIMIT ?`,[source,paperSize])[0].values;
    const points = new Map();
    for (const [id,point] of originals) {
      if (!points.has(point)) points.set(point,clone('knowledge_point',point,{course_id:course}));
      clone('question',id,{course_id:course,knowledge_point_id:points.get(point)});
    }
    const subjective = db.exec("SELECT id,knowledge_point_id FROM question WHERE course_id=? AND question_type='short_answer' AND is_active=1 ORDER BY id LIMIT 1",[source])[0].values[0];
    const [subjectiveSource,subjectivePoint] = subjective;
    if (!points.has(subjectivePoint)) points.set(subjectivePoint,clone('knowledge_point',subjectivePoint,{course_id:course}));
    const subjectiveId = clone('question',subjectiveSource,{course_id:course,knowledge_point_id:points.get(subjectivePoint)});
    const secondExam = clone('exam',1,{course_id:course});
    db.run("INSERT INTO exam_enroll(exam_id,student_id,allow,enroll_status) SELECT ?,id,1,'normal' FROM user WHERE class_id=? AND role='student'",[secondExam,secondClass]);
    const candidates = db.exec(`SELECT e.id, c.id, c.class_id FROM exam e
      JOIN course c ON c.id=e.course_id
      WHERE NOT EXISTS (SELECT 1 FROM exam_attempt a WHERE a.exam_id=e.id)
      ORDER BY e.id`)[0].values;
    const startsAt = new Date(Date.now()-120000).toISOString();
    const endsAt = new Date(Date.now()+3600000).toISOString();
    for (const [id, courseId, classId] of candidates) {
      if (exams.some(exam => exam.classId === classId)) continue;
      const roster = (db.exec(`SELECT r.student_id FROM exam_enroll r JOIN user u ON u.id=r.student_id
        WHERE r.exam_id=? AND r.allow=1 AND r.enroll_status='normal' AND u.class_id=?
        ORDER BY r.student_id`, [id,classId])[0]?.values ?? []).flat();
      if (roster.length < 10) continue;
      const questions = db.exec(`SELECT id,answer FROM question WHERE course_id=? AND is_active=1
        AND question_type IN ('single_choice','multi_choice','true_false') ORDER BY id LIMIT ?`,
      [courseId,paperSize])[0]?.values ?? [];
      if (questions.length !== paperSize) continue;
      if (id === secondExam) {
        questions.pop();
        // Submit a genuine nonblank short-answer response for every student.
        questions.push([subjectiveId,'按照题目给出的条件逐步分析并说明结论。']);
      }
      const seedRoster = [...roster];
      for (let n = roster.length; n < studentsPerClass; n++) {
        const seedId = seedRoster[n % seedRoster.length];
        const seedName = db.exec('SELECT username FROM user WHERE id=?', [seedId])[0].values[0][0];
        const username = 'exam_load_' + classId + '_' + n;
        const studentId = clone('user', seedId, { username, real_name: username, student_no: null, email: null });
        db.run("INSERT INTO exam_enroll(exam_id,student_id,allow,enroll_status) VALUES(?,?,1,'normal')", [id,studentId]);
        roster.push(studentId);
        accounts.push({ username, password: demoPassword(seedName) });
      }
      const questionIds = questions.map(([questionId]) => questionId);
      exams.push({ id, classId, roster, questionIds, references:new Map(questions),subjectiveId:id===secondExam?subjectiveId:null });
      db.run("UPDATE exam SET status='active', grades_published=0, start_at=?, end_at=?, duration=60, proctor_config=?, randomized=0, question_ids=?, question_scores=?, has_subjective=? WHERE id=?", [
        startsAt, endsAt, JSON.stringify({ require_face:false, fullscreen_locked:false }),
        JSON.stringify(questionIds), JSON.stringify(Object.fromEntries(questionIds.map(questionId => [questionId, 2]))), Number(id===secondExam), id,
      ]);
    }
    assert.ok(exams.length >= 2, 'seed must supply two classes with eligible 50-question papers');
    fs.writeFileSync(file, db.export());
  } finally { db.close(); }
}

function responseFor(baseURL, session, pathname, body) {
  return fetch(baseURL + pathname, {
    headers: { cookie:session.cookie, 'Content-Type':'application/json' },
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
}

let phase = 'setup';
smoke(async ({ baseURL, backupDir }) => {
  phase = 'login';
  const sessions = [];
  for (const { username, password } of accounts) {
    const login = await responseFor(baseURL, {}, '/api/auth/login', { username, password });
    assert.equal(login.status, 200);
    const { user } = await login.json();
    const cookie = login.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const exam = exams.find(candidate => candidate.roster.includes(user.id));
    if (exam) sessions.push({ id:user.id, cookie, exam });
  }
  for (const exam of exams) {
    const enrolled = sessions.filter(s => s.exam === exam);
    assert.deepEqual(enrolled.map(s=>s.id).sort((a,b)=>a-b),exam.roster);
    const outsider = sessions.find(s => s.exam !== exam);
    assert.ok(outsider);
    assert.equal((await responseFor(baseURL, outsider, endpoint(exam)+'/start', {})).status,403);
  }

  phase = 'concurrent entry and draft';
  const answerFor = (s, id, wave = waves) => id !== s.exam.subjectiveId && (s.id + id + wave) % 11 === 0 ? '' : s.exam.references.get(id);
  await Promise.all(sessions.map(async s => {
    const start = await responseFor(baseURL, s, endpoint(s.exam)+'/start', {});
    assert.equal(start.status, 200);
    const { attempt } = await start.json();
    s.attemptId = attempt.id;
    s.revision = 0;
  }));

  const draftWaveMs = [];
  for (let wave = 1; wave <= waves; wave++) {
    phase = 'draft wave ' + wave;
    if (wave > 1) await delay(intervalMs);
    const start = performance.now();
    await Promise.all(sessions.map(async s => {
      const draft = await responseFor(baseURL, s, endpoint(s.exam)+'/answer', {
        attempt_id:s.attemptId,
        revision:s.revision,
        answers: s.exam.questionIds.slice(0, 25).map(id => ({
          question_id:id, student_answer:answerFor(s,id,wave),
        })),
      });
      assert.equal(draft.status, 200);
      const revision = Date.parse((await draft.json()).saved_at);
      assert.ok(Number.isFinite(revision) && revision > s.revision);
      s.revision = revision;
    }));
    draftWaveMs.push(Math.round(performance.now() - start));
  }

  phase = 'concurrent final submits and retries';
  const started = performance.now();
  await Promise.all(sessions.map(async s => {
    const body = {
      attempt_id:s.attemptId,
      revision:s.revision,
      answers:s.exam.questionIds.slice(25).map(id => ({ question_id:id, student_answer:answerFor(s,id) })),
    };
    const submits = await Promise.all([1,2].map(() => responseFor(baseURL,s,endpoint(s.exam)+'/submit',body)));
    assert.deepEqual(submits.map(r=>r.status).sort(),[200,400]);
  }));
  const elapsedMs = Math.round(performance.now()-started);

  phase = 'results remain hidden';
  await Promise.all(sessions.map(async s => {
    const result = await responseFor(baseURL,s,endpoint(s.exam)+'/result');
    assert.equal(result.status,200);
    assert.equal((await result.json()).can_view,false);
  }));

  phase = 'persisted answers and grading rows';
  const db = await readDb(path.join(path.dirname(backupDir),'test.db'));
  try {
    for (const exam of exams) {
      const attempts = db.exec("SELECT student_id,status FROM exam_attempt WHERE exam_id=? ORDER BY student_id",[exam.id])[0].values;
      assert.deepEqual(attempts, exam.roster.map(id=>[id,'submitted']));
      const enrolled = sessions.filter(s=>s.exam===exam).sort((a,b)=>a.id-b.id);
      const expected = enrolled.flatMap(s=>exam.questionIds.map(id=>[s.id,id,answerFor(s,id)]));
      const rows = db.exec("SELECT student_id,question_id,student_answer FROM exam_answer WHERE exam_id=? ORDER BY student_id,question_id",[exam.id])[0].values;
      assert.deepEqual(rows, expected);
      const tasks = db.exec("SELECT student_id,question_id,student_answer FROM exam_grading WHERE exam_id=? ORDER BY student_id,question_id",[exam.id])[0].values;
      assert.deepEqual(tasks,expected);
      if (exam.subjectiveId) {
        const states = db.exec("SELECT status FROM exam_grading WHERE exam_id=? AND question_id=?",[exam.id,exam.subjectiveId])[0].values.flat();
        assert.equal(states.length,exam.roster.length);
        assert.ok(states.every(state=>state==='queued'||state==='pending'));
      }
    }
  } finally { db.close(); }
  console.log('Isolated exam submit load passed', { classes:exams.length, students:sessions.length, paperSize, waves, intervalMs, draftRequests:sessions.length*waves, draftWaveMs, submitRequests:sessions.length*2, answerRows:sessions.length*paperSize, elapsedMs });
}, prepare).catch(error => {
  console.error('Exam submission load failed during',phase,error.name,error.code ?? '');
  if (error.name !== 'AssertionError') console.error(error.message);
  process.exitCode = 1;
});

