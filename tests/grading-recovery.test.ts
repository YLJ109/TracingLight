import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { closeDb, getDb, getSqlite, initDb } from '../src/storage/database/db';
import { gradingTask } from '../src/storage/database/shared/schema';
import { enqueueGrading, processGradingJobs, readGradingJob } from '../src/modules/jobs/grading-jobs';
import { POST as grade } from '../src/app/api/ai/grade/route';
import { POST as review } from '../src/app/api/teacher/assignments/grade/override/route';

const folder = mkdtempSync(join(tmpdir(), 'tl-grading-recovery-'));
const secret = randomUUID();
before(async () => {
  Object.assign(process.env, {
    JWT_SECRET: secret, DATABASE_PATH: join(folder, 'test.db'), TRACINGLIGHT_SQLITE_DRIVER: 'sqljs',
    AI_PROVIDER: 'legacy', AI_EXECUTION_MODE: 'direct', TL_EMBEDDING_MODE: 'off', ZHIPU_API_KEY: 'synthetic',
  });
  await initDb();
  getSqlite().run(`INSERT INTO school(id,name) VALUES(1,'S');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'C');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'M');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'A');
    INSERT INTO user(id,username,real_name,role,class_id) VALUES(1,'teacher','T','teacher',NULL),(3,'student','S','student',1);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'Course',1,1);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'Point');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(11,1,1,'short_answer','medium','SyntheticOne','reference',20),
            (12,1,1,'short_answer','medium','SyntheticTwo','reference',20),
            (13,1,1,'short_answer','medium','SyntheticThree','reference',20);`);
});
after(() => { closeDb(); rmSync(folder, { recursive: true, force: true }); });

function queue(id: number) {
  getSqlite().run(`INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
      VALUES(${id},1,1,'Synthetic','[11,12,13]','published','2020-01-01','2099-12-31');
    INSERT INTO answer(assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at)
      SELECT ${id},3,id,'Synthetic text',1,'2020-01-02' FROM question WHERE id IN (11,12,13);`);
  return enqueueGrading(1, id, 3);
}
function rows(id: number) {
  return getDb().select({
    id: gradingTask.id, question: gradingTask.question_id, override: gradingTask.teacher_override_score,
    status: gradingTask.status,
  }).from(gradingTask).where(eq(gradingTask.assignment_id, id)).all();
}
function teacher(body: object) {
  return new NextRequest('http://localhost/', {
    method: 'POST', headers: { Authorization: 'Bearer ' + jwt.sign({ userId: 1, role: 'teacher' }, secret) },
    body: JSON.stringify(body),
  });
}
function response(valid = true) {
  const content = JSON.stringify(valid ? {
    total_score: 20, full_score: 20, annotations: [], unmastered_knowledge_ids: [], error_type: '',
    dimension_scores: { knowledge_accuracy: 100, logic_completeness: 100, expression_clarity: 100, expansion: 0 },
    overall_comment: 'Synthetic',
  } : { total_score: -1 });
  return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
}

test('a batch cannot replace a teacher review made while an earlier question is running', async t => {
  const job = queue(21);
  const started = Promise.withResolvers<number>();
  const resume = Promise.withResolvers<void>();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options: RequestInit) => {
    if (++calls === 1) {
      started.resolve(String(options.body).includes('SyntheticTwo') ? 11 : 12);
      await resume.promise;
    }
    return response();
  });
  const processing = processGradingJobs();
  let taskId: number;
  let reviewed: number;
  try {
    reviewed = await started.promise;
    const single = await grade(teacher({ assignment_id: 21, student_id: 3, question_id: reviewed }));
    assert.equal(single.status, 200);
    taskId = (await single.json()).data.grading_task_id;
    assert.equal((await review(teacher({ grading_task_id: taskId, override_score: 0 }))).status, 200);
  } finally {
    resume.resolve();
    await processing;
  }
  assert.deepEqual(rows(21).filter(row => row.question === reviewed),
    [{ id: taskId, question: reviewed, override: 0, status: 'completed' }]);
  assert.equal(calls, 3);
  assert.equal(readGradingJob(job.id)?.result?.graded_count, 2);
});

test('a partial batch survives reopening and retries only timed out or malformed responses', async t => {
  const job = queue(22);
  let retry = false;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options: RequestInit) => {
    calls++;
    const body = String(options.body);
    if (!retry && body.includes('SyntheticOne')) throw new DOMException('Synthetic timeout', 'TimeoutError');
    return response(retry || !body.includes('SyntheticTwo'));
  });
  await processGradingJobs();
  const partial = readGradingJob(job.id);
  assert.equal(partial?.status, 'partial');
  assert.equal(partial.result?.failed_count, 2);
  assert.equal(calls, 5);
  const accepted = rows(22);
  assert.deepEqual(accepted.map(row => row.question), [13]);
  retry = true;
  const queued = enqueueGrading(1, 22, 3);
  assert.equal(queued.id, job.id);
  assert.ok(queued.createdAt > job.createdAt);
  closeDb();
  await initDb();
  assert.equal(readGradingJob(job.id)?.status, 'queued');
  await processGradingJobs();
  assert.equal(readGradingJob(job.id)?.status, 'succeeded');
  assert.equal(readGradingJob(job.id)?.result?.graded_count, 2);
  assert.equal(calls, 7);
  assert.deepEqual(rows(22).filter(row => row.question === 13), accepted);
  assert.equal(rows(22).length, 3);
});

test('a worker losing its lease cannot close the batch before restart recovery', async t => {
  const job = queue(23);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 2) getSqlite().run('UPDATE grading_job SET lease=0 WHERE assignment_id=23');
    return response();
  });
  await processGradingJobs();
  const retained = rows(23);
  assert.equal(retained.length, 1);
  assert.equal(calls, 2);
  assert.equal(readGradingJob(job.id)?.status, 'running');
  closeDb();
  await initDb();
  await processGradingJobs();
  assert.equal(readGradingJob(job.id)?.status, 'succeeded');
  assert.equal(readGradingJob(job.id)?.attempt, 2);
  assert.equal(calls, 4);
  assert.equal(rows(23).length, 3);
  assert.deepEqual(rows(23).filter(row => row.id === retained[0].id), retained);
});

test('changing a submission during inference stops the old batch and allows the new version', async t => {
  const job = queue(24);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1) getSqlite().run("UPDATE answer SET student_answer='Updated synthetic text' WHERE assignment_id=24");
    return response();
  });
  await processGradingJobs();
  assert.equal(calls, 1);
  assert.equal(readGradingJob(job.id)?.status, 'failed');
  assert.match(readGradingJob(job.id)?.error ?? '', /批改输入已变化/);
  assert.equal(rows(24).length, 0);
  const updated = enqueueGrading(1, 24, 3);
  assert.notEqual(updated.id, job.id);
  await processGradingJobs();
  assert.equal(readGradingJob(updated.id)?.status, 'succeeded');
  assert.equal(calls, 4);
  assert.equal(rows(24).length, 3);
});

test('retrying an identical review cannot add review rows or inflate mastery errors',async t=>{
  queue(31);
  t.mock.method(globalThis,'fetch',async()=>response());
  await processGradingJobs();
  const task=rows(31)[0];
  const sql=getSqlite();
  const counts=()=>sql.exec('SELECT (SELECT count(*) FROM review_record WHERE grading_task_id='+task.id+'),sum(error_count) FROM knowledge_mastery_log')[0].values[0];
  const body={grading_task_id:task.id,override_score:0,override_comment:'reviewed'};
  assert.equal((await review(teacher(body))).status,200);
  const original=counts();
  assert.equal((await review(teacher(body))).status,200);
  assert.deepEqual(counts(),original);
  assert.equal((await review(teacher({...body,override_score:false}))).status,400);
});

test('a teacher cannot modify grades for a withdrawn student or a returned answer',async t=>{
  queue(32);
  t.mock.method(globalThis,'fetch',async()=>response());
  await processGradingJobs();
  const task=rows(32)[0];
  const sql=getSqlite();
  const submit=()=>review(teacher({grading_task_id:task.id,override_score:1}));
  sql.run('UPDATE user SET is_active=0 WHERE id=3');
  try { assert.equal((await submit()).status,403); }
  finally {sql.run('UPDATE user SET is_active=1 WHERE id=3');}
  sql.run('UPDATE answer SET returned=1 WHERE assignment_id=32');
  assert.equal((await submit()).status,409);
  assert.equal(rows(32)[0].override,null);
});

test('teacher comparison settings use final scores once and only return aggregates',async t=>{
  const {GET:settings}=await import('../src/app/api/teacher/grading-config/route');
  const {gradingComparison}=await import('../src/services/grading-comparison');
  const sql=getSqlite();
  const stats=async()=>{
    const result=await settings(teacher({}));
    assert.equal(result.status,200);
    return (await result.json()).comparison;
  };
  assert.equal((await settings(new NextRequest('http://localhost/'))).status,401);
  queue(33);
  t.mock.method(globalThis,'fetch',async()=>response());
  await processGradingJobs();
  const [first,second,third]=rows(33);
  const before=await stats();
  const mark=async(id:number,value:number)=>{
    assert.equal((await review(teacher({grading_task_id:id,override_score:value}))).status,200);
  };
  await mark(first.id,10);
  await mark(first.id,0);
  await mark(second.id,20);
  assert.equal((await review(teacher({grading_task_id:third.id,override_comment:'no score'}))).status,200);
  const summary=await stats();
  assert.equal(summary.samples,before.samples+2);
  assert.equal(summary.higher,before.higher+1);
  assert.equal(summary.same,before.same+1);
  assert.equal(gradingComparison(9999).samples,0);
  assert.deepEqual(Object.keys(summary).sort(),['higher','lower','meanAbsoluteGap','same','samples']);
  assert.equal(sql.exec('SELECT count(*) FROM error_book WHERE grading_task_id='+first.id)[0].values[0][0],1);
  await mark(first.id,20);
  assert.equal(sql.exec('SELECT count(*) FROM error_book WHERE grading_task_id='+first.id)[0].values[0][0],0);
  sql.run('UPDATE answer SET returned=1 WHERE assignment_id=33');
  assert.deepEqual(await stats(),before);
  sql.run('UPDATE user SET is_active=0 WHERE id=3');
  try {assert.equal((await stats()).samples,0);}
  finally {sql.run('UPDATE user SET is_active=1 WHERE id=3');}
});

test('comparison CSV shares the latest valid grade with the summary and omits personal fields',async()=>{
  const {GET}=await import('../src/app/api/teacher/grading-config/route');
  const {gradingComparison}=await import('../src/services/grading-comparison');
  const sql=getSqlite();
  const csv=(userId?:number)=>GET(new NextRequest(
    'http://localhost/api/teacher/grading-config?format=csv&teacherId=4',
    {headers:userId?{Authorization:'Bearer '+jwt.sign({userId},secret)}:{}},
  ));
  const empty=async()=>{
    assert.equal(gradingComparison(4).samples,0);
    const result=await csv(4);
    assert.equal(result.status,204);
    assert.equal(await result.text(),'');
  };
  sql.run('SAVEPOINT anonymous_rows');
  try {
    sql.run(`INSERT INTO user(id,username,real_name,role)
        VALUES(4,'reviewer','Teacher','teacher'),(5,'unrelated','Other','teacher');
      INSERT INTO course(id,name,teacher_id,class_id) VALUES(91,'=Course,"A"',4,1);
      INSERT INTO knowledge_point(id,course_id,name) VALUES(91,91,'Concept');
      INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
        VALUES(91,91,91,'short_answer','medium','Question text','Private reference',20);
      INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
        VALUES(91,91,4,'Private title','[91]','published','2020-01-01','2099-12-31');
      INSERT INTO answer(id,assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at)
        VALUES(9101,91,3,91,'Private answer',1,'2020-01-02');
      INSERT INTO grading_task(id,assignment_id,answer_id,student_id,question_id,student_answer,knowledge_point_id,
        question_type,total_score,full_score,teacher_override_score,status,completed_at)
        VALUES(9101,91,9101,3,91,'Private answer',91,'short_answer',6,20,0,'completed','2020-01-03'),
              (9102,91,9101,3,91,'Private answer',91,'short_answer',12.5,20,16,'completed','2020-01-03');
      INSERT INTO review_record(grading_task_id,reviewer_id,reviewer_role,action,ai_score,final_score,comment)
        VALUES(9101,4,'teacher','modify',6,0,'Private first comment');`);
    assert.equal((await csv()).status,401);
    assert.equal((await csv(3)).status,403);
    await empty(); // The current task has no review yet.
    sql.run(`INSERT INTO review_record(grading_task_id,reviewer_id,reviewer_role,action,ai_score,final_score,comment)
      VALUES(9102,4,'teacher','modify',12.5,16,'Private second comment'),
            (9102,4,'teacher','modify',12.5,16,'Private duplicate comment');`);
    const result=await csv(4);
    assert.equal(result.status,200);
    assert.match(result.headers.get('content-type')!,/^text\/csv/);
    assert.equal(result.headers.get('cache-control'),'private, no-store');
    assert.equal(result.headers.get('content-disposition'),'attachment; filename="grading-comparison.csv"');
    assert.equal(Buffer.from(await result.arrayBuffer()).toString('utf8'),
      '\uFEFF"课程","题型","满分","建议分","复核分","绝对分差","绝对分差（百分制）"\r\n'+
      '"\'=Course,""A""","简答题","20","12.5","16","3.5","17.5"');
    assert.deepEqual(gradingComparison(4),{samples:1,same:0,higher:0,lower:1,meanAbsoluteGap:17.5});
    assert.equal((await csv(5)).status,204); // Supplied teacherId is ignored.
    sql.run('INSERT INTO course_roster_policy(course_id,manual) VALUES(91,1)');
    await empty();
    sql.run('INSERT INTO course_member(course_id,student_id) VALUES(91,3)');
    assert.equal((await csv(4)).status,200);
    sql.run('UPDATE answer SET returned=1 WHERE id=9101');
    await empty();
    sql.run("UPDATE answer SET returned=0,submitted_at='2020-01-04' WHERE id=9101");
    await empty();
    sql.run("UPDATE answer SET submitted_at='2020-01-02',student_answer='New answer' WHERE id=9101");
    await empty();
    sql.run("UPDATE answer SET student_answer='Private answer' WHERE id=9101;UPDATE user SET is_active=0 WHERE id=4");
    assert.equal((await csv(4)).status,401);
  } finally {
    sql.run('ROLLBACK TO anonymous_rows; RELEASE anonymous_rows');
  }
});
