/** Synthetic isolated database and provider. Never reads the user's database. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { initDb, closeDb, getDb } from '../src/storage/database/db';
import { sql as rawSql } from 'drizzle-orm';
import { POST as generate } from '../src/app/api/ai/generate-questions/route';
import { POST as grade } from '../src/app/api/ai/grade/route';
import { POST as batchGrade } from '../src/app/api/ai/grade/batch/route';
import { POST as bankSave } from '../src/app/api/teacher/questions/bank/route';
import { computeGrade } from '../src/services/grading.service';
import { processExamGradingJobs } from '../src/modules/jobs/exam-grading';
import { enqueueGrading, processGradingJobs, readGradingJob } from '../src/modules/jobs/grading-jobs';

const SECRET = 'synthetic-ai-core-regression-only';
let sql: { run: (s: string) => void };
const item = {content: '下列哪种数据结构具有先进先出的特点？', question_type: 'single_choice', difficulty: 'medium', options: {A:'队列',B:'栈',C:'树',D:'图'}, answer:'A', analysis:'队列在一端插入而在另一端删除，先进入的数据先离开，因此符合先进先出原则。', default_score:10};
const request = (path: string, body: unknown) => new NextRequest('http://localhost'+path, {
  method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer '+jwt.sign({userId:1,username:'teacher-one',role:'teacher',token_version:0},SECRET)}, body:JSON.stringify(body),
});
const payload = {course_id:1, knowledge_point_id:1, question_type:'single_choice', difficulty:'medium', count:1, persist:false};

before(async () => {
  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(),'tl-ai-core-')), 'synthetic.db');
  process.env.TL_EMBEDDING_MODE = 'off';
  process.env.JWT_SECRET = SECRET;
  process.env.AI_PROVIDER = 'legacy';
  process.env.ZHIPU_API_KEY = 'synthetic-provider-key-not-real';
  await initDb();
  sql = { run: (statements: string) => {
    if (['native','node'].includes(process.env.TRACINGLIGHT_SQLITE_DRIVER ?? '')) {
      (getDb() as unknown as { $client: { exec: (s: string) => void } }).$client.exec(statements);
    } else {
      (globalThis as any).__TL_SQLJS.run(statements);
    }
  } };
  sql.run(`INSERT INTO school(id,name) VALUES(1,'Synthetic school');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'Synthetic college');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'Synthetic major');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'Synthetic class A'),(2,1,'Synthetic class B');
    INSERT INTO user(id,username,real_name,role,class_id) VALUES(1,'teacher-one','Teacher one','teacher',NULL),(2,'teacher-two','Teacher two','teacher',NULL),(3,'student-one','Student one','student',1),(4,'student-two','Student two','student',2);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'Course A',1,1),(2,'Course B',2,2);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'Knowledge A'),(2,2,'Knowledge B');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score) VALUES(11,1,1,'single_choice','medium','Synthetic A','A',10),(12,2,2,'single_choice','medium','Synthetic B','A',10);
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time) VALUES(21,1,1,'Assignment A','[11]','published','2026-10-01','2026-12-01'),(22,2,2,'Assignment B','[12]','published','2026-10-01','2026-12-01');
    INSERT INTO answer(id,assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at) VALUES(31,21,3,11,'A',1,'2026-10-24 00:00:00'),(32,22,4,12,'A',1,'2026-10-24 00:00:00');`);
});
after(() => closeDb());

function provider(t: any, output: unknown = [item], capture?: (body: any) => void) {
  let calls=0;
  t.mock.method(globalThis,'fetch',async (_url: unknown, options: any) => {
    calls++;capture?.(JSON.parse(options.body));
    return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(output)},finish_reason:'stop'}]}),{headers:{'Content-Type':'application/json'}});
  });
  return () => calls;
}

test('generation denies a different teacher course before contacting provider',async t => {
  const calls=provider(t);
  const res=await generate(request('/api/ai/generate-questions',{...payload,course_id:2,knowledge_point_id:2}));
  assert.equal(res.status,403);assert.equal(calls(),0);
});
test('single grading denies another teacher assignment and student',async t => {
  const calls=provider(t);
  const res=await grade(request('/api/ai/grade',{assignment_id:22,student_id:4,question_id:12}));
  assert.equal(res.status,403);assert.equal(calls(),0);
});
test('batch grading denies another teacher assignment and student',async t => {
  const calls=provider(t);
  const res=await batchGrade(request('/api/ai/grade/batch',{assignment_id:22,student_id:4}));
  assert.equal(res.status,403);assert.equal(calls(),0);
});
test('generation rejects a zero question count before provider use',async t => {
  const calls=provider(t);
  const res=await generate(request('/api/ai/generate-questions',{...payload,count:0}));
  assert.equal(res.status,400);assert.equal(calls(),0);
});
test('teacher custom requirements reach the generation request',async t => {
  let prompt='';provider(t,[item],body=>prompt=JSON.stringify(body.messages));
  const res=await generate(request('/api/ai/generate-questions',{...payload,custom_prompt:'SYNTHETIC: 使用队列实际应用情境'}));
  assert.equal(res.status,200);assert.match(prompt,/SYNTHETIC: 使用队列实际应用情境/);
});
test('a database write error never reports persisted success',async t => {
  provider(t);sql.run("CREATE TEMP TRIGGER synthetic_insert_failure BEFORE INSERT ON question BEGIN SELECT RAISE(FAIL,'synthetic insert failure'); END;");
  try {const res=await generate(request('/api/ai/generate-questions',{...payload,persist:true}));
    assert.equal(res.status,500);assert.notEqual((await res.json()).success,true);
  } finally {sql.run('DROP TRIGGER IF EXISTS synthetic_insert_failure');}
});
test('malformed generated questions cannot enter the question bank',async t => {
  provider(t,[{...item,content:'',answer:''}]);
  const res=await generate(request('/api/ai/generate-questions',{...payload,persist:true}));
  assert.equal(res.status,502);assert.notEqual((await res.json()).success,true);
});
test('AI cannot redefine the question full score',async t => {
  provider(t,{total_score:80,full_score:100,dimension_scores:{knowledge_accuracy:80,logic_completeness:80,expression_clarity:80,expansion:80},annotations:[],unmastered_knowledge_ids:[],error_type:'',overall_comment:'Synthetic response'});
  await assert.rejects(()=>computeGrade({id:13,knowledge_point_id:1,question_type:'short_answer',content:'Synthetic explanation',answer:'Synthetic reference',default_score:20} as any,'Synthetic student answer','Knowledge A'));
});
test('a short meaningful subjective answer is evaluated rather than assigned zero',async t => {
  const calls=provider(t,{total_score:20,full_score:20,dimension_scores:{knowledge_accuracy:100,logic_completeness:100,expression_clarity:100,expansion:0},annotations:[],unmastered_knowledge_ids:[],error_type:'',overall_comment:'Synthetic correct'});
  const result=await computeGrade({id:13,knowledge_point_id:1,question_type:'short_answer',content:'What is zero minus zero?',answer:'0',default_score:20} as any,'0','Knowledge A');
  assert.equal(calls(),1);assert.equal(result.total_score,20);
});

test('grading rejects invalid IDs and malformed JSON without provider use', async t => {
  const calls=provider(t);
  for (const handler of [grade,batchGrade]) {
    const res=await handler(request('/api/ai/grade',{assignment_id:-1,student_id:3,question_id:11}));
    assert.equal(res.status,400);
    const malformed=request('/api/ai/grade',{});
    const bad=new NextRequest(malformed.url,{method:'POST',headers:malformed.headers,body:'{'});
    assert.equal((await handler(bad)).status,400);
  }
  assert.equal(calls(),0);
});

test('single and batch grading reject drafts and returned answers', async t => {
  const calls=provider(t);
  for (const state of ['is_submitted=0','is_submitted=1, returned=1']) {
    sql.run(`UPDATE answer SET ${state} WHERE id=31`);
    try {
      assert.equal((await grade(request('/api/ai/grade',{assignment_id:21,student_id:3,question_id:11}))).status,400);
      assert.equal((await batchGrade(request('/api/ai/grade/batch',{assignment_id:21,student_id:3}))).status,400);
    } finally {sql.run('UPDATE answer SET is_submitted=1, returned=0 WHERE id=31');}
  }
  assert.equal(calls(),0);
});

test('single grading refuses a question outside the selected assignment', async t => {
  const calls=provider(t);
  const res=await grade(request('/api/ai/grade',{assignment_id:21,student_id:3,question_id:12}));
  assert.equal(res.status,400);assert.equal(calls(),0);
});

test('preview generation leaves the bank untouched; explicit persistence stores the validated batch', async t => {
  const calls=provider(t);
  const before=countRows('question');
  const preview=await generate(request('/api/ai/generate-questions',payload));
  assert.equal(preview.status,200);assert.equal(countRows('question'),before);
  const saved=await generate(request('/api/ai/generate-questions',{...payload,persist:true}));
  const data=await saved.json();
  assert.equal(saved.status,200);assert.equal(data.data.persisted,true);
  assert.equal(data.data.inserted.length,1);assert.equal(countRows('question'),before+1);
  assert.equal(calls(),2);
});

test('question-bank save refuses a foreign knowledge point even with an owned course', async t => {
  const calls=provider(t);
  const before=countRows('question');
  const res=await bankSave(request('/api/teacher/questions/bank',{...item,course_id:1,knowledge_point_id:2,source:'ai'}));
  assert.equal(res.status,403);assert.equal(countRows('question'),before);assert.equal(calls(),0);
});

test('single subjective grading returns a safe HTTP error for invalid AI scoring and saves nothing', async t => {
  sql.run("INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score) VALUES(113,1,1,'short_answer','medium','Explain zero','0',20); UPDATE assignment SET question_ids='[11,113]' WHERE id=21; INSERT INTO answer(id,assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at) VALUES(33,21,3,113,'0',1,'2026-10-24 00:00:00');");
  const calls=provider(t,{total_score:80,full_score:100,dimension_scores:{knowledge_accuracy:80,logic_completeness:80,expression_clarity:80,expansion:80},annotations:[],unmastered_knowledge_ids:[],error_type:'',overall_comment:'PRIVATE_SYNTHETIC_MODEL_OUTPUT'});
  const before=countRows('grading_task');
  const res=await grade(request('/api/ai/grade',{assignment_id:21,student_id:3,question_id:113}));
  assert.ok(res instanceof Response);assert.equal(res.status,502);
  const data=await res.json();assert.equal(data.code,'AI_INVALID_RESPONSE');
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE_SYNTHETIC_MODEL_OUTPUT/);
  assert.equal(countRows('grading_task'),before);assert.equal(calls(),3);
});

test('batch grading saves rule and AI grades, remains unpublished, and repeated requests skip completed grades', async t => {
  const calls=provider(t,{total_score:20,full_score:20,dimension_scores:{knowledge_accuracy:100,logic_completeness:100,expression_clarity:100,expansion:0},annotations:[],unmastered_knowledge_ids:[],error_type:'',overall_comment:'Synthetic correct'});
  const res=await batchGrade(request('/api/ai/grade/batch',{assignment_id:21,student_id:3}));
  const data=await res.json();
  assert.equal(res.status,200);assert.equal(data.data.graded_count,2);assert.equal(data.data.failed_count,0);
  assert.deepEqual(data.data.results.map((r:any)=>r.total_score).sort((a:number,b:number)=>a-b),[10,20]);
  assert.equal(calls(),1);
  assert.equal(getDb().get<{grades_published:number}>(rawSql.raw('SELECT grades_published FROM assignment WHERE id=21'))!.grades_published,0);
  const again=await batchGrade(request('/api/ai/grade/batch',{assignment_id:21,student_id:3}));
  assert.equal((await again.json()).data.graded_count,0);assert.equal(calls(),1);
});

test('provider rate limits are returned once without retries or upstream body exposure', async t => {
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('PRIVATE_SYNTHETIC_UPSTREAM_BODY',{status:429});});
  const res=await generate(request('/api/ai/generate-questions',payload));
  assert.equal(res.status,429);assert.equal(calls,1);
  const data=await res.json();assert.equal(data.code,'AI_RATE_LIMITED');
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE_SYNTHETIC_UPSTREAM_BODY/);
});

function countRows(table:string):number {
  assert.ok(['question','grading_task'].includes(table));
  return Number(getDb().get<{ count: number }>(rawSql.raw(`SELECT count(*) as count FROM ${table}`))!.count);
}

test('stale model output cannot overwrite an answer changed during inference', async t => {
  const before = countRows('grading_task');
  provider(t, {total_score:20,full_score:20,dimension_scores:{knowledge_accuracy:100,logic_completeness:100,expression_clarity:100,expansion:0},annotations:[],unmastered_knowledge_ids:[],error_type:'',overall_comment:'Synthetic'}, () => {
    sql.run("UPDATE answer SET student_answer='changed while grading' WHERE id=33");
  });
  const response = await grade(request('/api/ai/grade',{assignment_id:21,student_id:3,question_id:113}));
  assert.equal(response.status, 500);
  assert.equal(countRows('grading_task'), before);
  sql.run("UPDATE answer SET student_answer='0' WHERE id=33");
});

test('persistent grading jobs deduplicate and recover an expired execution without duplicate grades', async () => {
  sql.run("INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time) VALUES(501,1,1,'Durable assignment','[11]','published','2026-10-01','2026-12-01'); INSERT INTO answer(id,assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at) VALUES(501,501,3,11,'A',1,'2026-10-24 00:00:00');");
  const job = enqueueGrading(1, 501, 3);
  assert.equal(enqueueGrading(1,501,3).id, job.id);
  await processGradingJobs();
  assert.equal(readGradingJob(job.id)?.status, 'succeeded');
  const before = countRows('grading_task');
  // Simulate a process that saved grades but died before saving its terminal job state.
  getDb().run(rawSql.raw(`UPDATE grading_job SET status='running',lease=0 WHERE id='${job.id}'`));
  await processGradingJobs();
  assert.equal(readGradingJob(job.id)?.status, 'succeeded');
  assert.equal(countRows('grading_task'), before);
});

const studentRequest = (body: unknown) => new NextRequest('http://localhost/', {
  method: 'POST', headers: { Authorization: 'Bearer ' + jwt.sign({ userId: 3, role: 'student' }, SECRET) },
  body: JSON.stringify(body),
});

test('exam submission saves the final answer before grading', async () => {
  const { POST } = await import('../src/app/api/student/exams/[id]/submit/route');
  sql.run(`INSERT INTO exam(id,course_id,teacher_id,title,start_at,question_ids) VALUES(91,1,1,'unit','2020-01-01','[11]');
    UPDATE exam SET status='active' WHERE id=91;
    INSERT INTO exam_enroll(id,exam_id,student_id) VALUES(91,91,3);
    INSERT INTO exam_attempt(id,exam_id,enroll_id,student_id,started_at,deadline) VALUES(91,91,91,3,'2020-01-01','2099-01-01');
    INSERT INTO exam_answer(attempt_id,exam_id,student_id,question_id,student_answer) VALUES(91,91,3,11,'B');`);
  const response = await POST(studentRequest({ answers: [{ question_id: 11, student_answer: 'A' }] }),
    { params: Promise.resolve({ id: '91' }) });
  assert.equal(response.status, 200);
  assert.equal(getDb().get(rawSql.raw("SELECT student_answer FROM exam_answer WHERE attempt_id=91")).student_answer, 'A');
  const { GET, POST:review } = await import('../src/app/api/student/exams/[id]/result/route');
  const context = { params: Promise.resolve({ id: '91' }) };
  const result = async () => (await GET(studentRequest({}), context)).json();
  assert.equal((await review(studentRequest({}),context)).status,409);
  assert.equal((await review(request('/',{}),context)).status,403);
  assert.equal((await result()).can_view,false);
  assert.equal(getDb().get(rawSql.raw("SELECT status FROM exam_grading WHERE exam_id=91")).status,'queued');
  await processExamGradingJobs();
  assert.equal(getDb().get(rawSql.raw("SELECT status FROM exam_grading WHERE exam_id=91")).status,'completed');
  sql.run("UPDATE exam SET grades_published=1,status='closed' WHERE id=91; UPDATE exam_grading SET teacher_override_score=0 WHERE exam_id=91; INSERT INTO exam_appeal(exam_id,student_id,question_id,reason) VALUES(91,4,11,'private')");
  const view = await result();
  assert.equal(view.items[0].appeal,null);
  assert.equal(view.summary.got_score,0);
  assert.equal(view.review[0].earned,0);
  assert.deepEqual(view.review[0].missed,[1]);
  sql.run("INSERT INTO exam_appeal(exam_id,student_id,question_id,reason) VALUES(91,3,11,'own')");
  assert.equal((await result()).items[0].appeal.reason,'own');
});

test('assignment submission, teacher release, grade visibility and cross-class review isolation', async () => {
  const { POST } = await import('../src/app/api/student/assignments/submit/route');
  const { GET } = await import('../src/app/api/student/errors/route');
  sql.run(`INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
    VALUES(92,1,1,'unit','[11]','published','2098-01-01','2099-01-01');`);
  const body = { assignment_id: 92, answers: [{ question_id: 11, student_answer: 'B' }] };
  assert.equal((await POST(studentRequest(body))).status, 400);
  sql.run("UPDATE assignment SET start_time='2020-01-01' WHERE id=92");
  const response = await POST(studentRequest(body));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).objectiveGrades, undefined);
  assert.equal((await POST(studentRequest({ ...body, save_only: true }))).status, 409);
  const errors = async () => (await (await GET(studentRequest({}))).json()).data.some((e: {assignment_id:number}) => e.assignment_id === 92);
  assert.equal(await errors(), false);
  const { POST: publish } = await import('../src/app/api/teacher/assignments/[id]/publish-grades/route');
  const { GET: detail } = await import('../src/app/api/student/assignments/[id]/route');
  const context = { params: Promise.resolve({ id: '92' }) };
  const actor = (userId: number, role: string) => new NextRequest('http://localhost/', {
    method: 'POST', headers: { Authorization: 'Bearer ' + jwt.sign({ userId, role }, SECRET) },
    body: JSON.stringify(body),
  });
  sql.run("INSERT INTO user(id,username,real_name,role) VALUES(992,'admin-92','Admin','admin')");
  assert.equal((await POST(actor(4,'student'))).status,403);
  assert.equal((await publish(actor(2,'teacher'),context)).status,404);
  assert.equal((await publish(actor(992,'admin'),context)).status,403);
  const readWork = async () => (await (await detail(studentRequest({}),context)).json()).data;
  assert.equal((await readWork()).questions[0].answer,null);
  assert.equal(getDb().get(rawSql.raw("SELECT count(*) AS n FROM grading_job WHERE assignment_id=92 AND status='queued'")).n,1);
  assert.equal((await publish(request('/',{}),context)).status,409);
  await processGradingJobs();
  assert.equal((await readWork()).my_score,null);
  assert.equal(await errors(),false);
  const release = () => publish(request('/',{}),context);
  sql.run("UPDATE assignment SET question_ids='[11,113]' WHERE id=92");
  assert.equal((await release()).status,409);
  assert.equal(await errors(),false);
  sql.run("UPDATE assignment SET question_ids='[11]' WHERE id=92");
  assert.equal((await release()).status,200);
  assert.equal((await release()).status,200);
  const released = await readWork();
  assert.equal(released.questions[0].answer,'A');
  assert.equal(released.my_score,0);
  assert.equal((await POST(studentRequest(body))).status,403);
  assert.equal(getDb().get(rawSql.raw("SELECT count(*) AS n FROM audit_log WHERE action='assignment_grades_published' AND target_id='92'")).n,1);
  assert.equal(await errors(), true);
  try {
    const { resolveStudentClassId } = await import('../src/lib/course-access');
    sql.run('UPDATE user SET class_id=2 WHERE id=3');
    assert.equal(await errors(), false);
    sql.run('UPDATE user SET class_id=NULL WHERE id=3');
    assert.equal(await errors(), false);
    assert.equal(await resolveStudentClassId({ userId: 3, username: 'student-one', role: 'student', classId: 1, studentLevel: null }), null);
  } finally {
    sql.run('UPDATE user SET class_id=1 WHERE id=3');
  }
  assert.equal(await errors(), true);
  assert.equal(getDb().get(rawSql.raw('PRAGMA foreign_keys')).foreign_keys, 1);
});

test('batch enqueue deduplicates students and ignores unrelated bank edits', async () => {
  const { POST } = await import('../src/app/api/teacher/grading-jobs/route');
  const response = await POST(request('/', { assignment_id: 92, student_ids: [3,3] }));
  assert.equal(response.status, 202);
  const { jobs } = (await response.json()).data;
  assert.equal(jobs.length, 1);
  sql.run("UPDATE question SET content='unrelated' WHERE id=113");
  await processGradingJobs();
  assert.equal(readGradingJob(jobs[0])?.status, 'succeeded');
});

test('teacher of two classes cannot grade a student outside the assignment roster', async () => {
  const { POST } = await import('../src/app/api/teacher/grading-jobs/route');
  sql.run("INSERT INTO course(id,name,teacher_id,class_id) VALUES(93,'second class',1,2)");
  const response = await POST(request('/', { assignment_id: 21, student_ids: [3,4] }));
  assert.equal(response.status, 403);
});

test('queued work survives closing and reopening SQLite', async () => {
  sql.run(`INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
    VALUES(94,1,1,'reopen','[11]','published','2026-01-01','2026-12-01');
    INSERT INTO answer(assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at)
    VALUES(94,3,11,'A',1,'2026-03-01');`);
  const job = enqueueGrading(1,94,3);
  closeDb();
  await initDb();
  assert.equal(readGradingJob(job.id)?.status, 'queued');
  await processGradingJobs();
  assert.equal(readGradingJob(job.id)?.status, 'succeeded');
});

test('lease takeover reuses Worker request and rejects the previous owner at grade commit', async t => {
  sql.run(`INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
    VALUES(95,1,1,'lease','[113]','published','2026-01-01','2026-12-01');
    INSERT INTO answer(assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at)
    VALUES(95,3,113,'synthetic answer',1,'2026-03-01');`);
  const job = enqueueGrading(1,95,3);
  const before = countRows('grading_task');
  const env = { AI_EXECUTION_MODE: 'worker', AI_SERVICE_URL: 'http://localhost', AI_SERVICE_TOKEN: 'x'.repeat(40) };
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
    process.env[key] = value;
  }
  const ids: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options: RequestInit) => {
    if (options.method === 'POST') {
      ids.push(JSON.parse(String(options.body)).id);
      return Response.json({});
    }
    if (ids.length === 1) sql.run(`UPDATE grading_job SET attempt=attempt+1,lease=0 WHERE id='${job.id}'`);
    return Response.json({ state:'succeeded', result: JSON.stringify({
      total_score:20,full_score:20,dimension_scores:{knowledge_accuracy:100,logic_completeness:100,expression_clarity:100,expansion:0},
      annotations:[],unmastered_knowledge_ids:[],error_type:'',overall_comment:'Synthetic',
    }) });
  });
  await processGradingJobs();
  assert.equal(countRows('grading_task'), before);
  await processGradingJobs();
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
  assert.equal(readGradingJob(job.id)?.status, 'succeeded');
  assert.equal(countRows('grading_task'), before+1);
});

test('retrieval includes a relevant class source without exposing another class', async () => {
  const { courseContext } = await import('../src/lib/ai/course-context');
  sql.run(`INSERT INTO learning_material(course_id, teacher_id, title, type, content)
    VALUES(1,1,'归并排序','document','合并有序序列'),(2,2,'归并排序','document','foreign-material');`);
  const context = await courseContext({ userId:3, role:'student', classId:2, studentLevel:null, username:'student-one' }, '介绍归并排序');
  assert.match(context,/合并有序序列/);
  assert.doesNotMatch(context,/foreign-material/);
});

test('active grading lookup survives refresh and hides reassigned learners', async () => {
  const { GET } = await import('../src/app/api/teacher/grading-jobs/route');
  const job = enqueueGrading(1,21,3);
  const active = async () => {
    const response = await GET(request('/api/teacher/grading-jobs?active=1', {}));
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  assert.deepEqual(await active(), [{ id: job.id, assignmentId:21, studentId:3 }]);
  assert.deepEqual(await active(), [{ id: job.id, assignmentId:21, studentId:3 }]);
  sql.run('UPDATE user SET class_id=2 WHERE id=3');
  assert.deepEqual(await active(), []);
  sql.run('UPDATE user SET class_id=1 WHERE id=3');
  await processGradingJobs();
  assert.deepEqual(await active(), []);
});

test('SQLite session pins its file and detaches process handlers on close', async t => {
  if (['native','node'].includes(process.env.TRACINGLIGHT_SQLITE_DRIVER ?? '')) return t.skip('sql.js snapshot hooks only');
  const { existsSync } = await import('node:fs');
  const original = process.env.DATABASE_PATH!;
  const alternate = original + '.alternate';
  const listeners = process.listenerCount('SIGINT');
  process.env.DATABASE_PATH = alternate;
  try {
    closeDb();
    assert.equal(existsSync(alternate), false);
    assert.equal(process.listenerCount('SIGINT'), listeners - 1);
  } finally {
    process.env.DATABASE_PATH = original;
    await initDb();
  }
  assert.equal(process.listenerCount('SIGINT'), listeners);
});

test('unreleased exam answers stay out of review and AI analysis until published', async () => {
  const { GET } = await import('../src/app/api/student/errors/route');
  const { POST } = await import('../src/app/api/ai/analyze-error/route');
  sql.run(`INSERT INTO exam(id,course_id,teacher_id,title,status,start_at,question_ids,grades_published)
    VALUES(9191,1,1,'Unreleased','closed','2020-01-01','[11]',0);
    INSERT INTO error_book(id,student_id,exam_id,knowledge_point_id,question_id,correct_answer)
    VALUES(9191,3,9191,1,11,'hidden-until-release')`);
  const list = async () => (await GET(studentRequest({}))).text();
  assert.doesNotMatch(await list(), /hidden-until-release/);
  assert.equal((await POST(studentRequest({ error_book_id:9191 }))).status,404);
  sql.run('UPDATE exam SET grades_published=1 WHERE id=9191');
  assert.match(await list(), /hidden-until-release/);
});

test('score bands include fractional marks, zero and full marks on different scales', async () => {
  const { scoreDistribution } = await import('../src/lib/assignment-stats');
  const counts = (scores: number[], full: number) => scoreDistribution(scores, full).map(r => r.count);
  assert.deepEqual(counts([0,59.9,60,70,80,89.5,90,100],100), [2,2,1,1,2]);
  assert.deepEqual(counts([0,27,31.5,36,40.5,45],45), [2,1,1,1,1]);
  assert.deepEqual(counts([],0), [0,0,0,0,0]);
});

test('only current submitted answers contribute, including teacher override of zero', async () => {
  const { assignmentStats } = await import('../src/lib/assignment-stats');
  const student = { id:3, real_name:'Synthetic', student_level:null };
  const answer = { id:42, student_id:3, question_id:11, is_submitted:true, returned:false };
  const grade = { id:1, student_id:3, question_id:11, answer_id:42, completed_at:'2026-10-24',
    full_score:10, total_score:10, teacher_override_score:null };
  const rows = [grade, {...grade,id:2,teacher_override_score:0}, {...grade,id:3,answer_id:40}];
  const [stat] = assignmentStats([student],[11],[answer],rows);
  assert.equal(stat.status,'completed');
  assert.equal(stat.totalScore,0);
  assert.equal(stat.completedCount,1);
  assert.equal(assignmentStats([student],[11],[{...answer,returned:true}],rows)[0].status,'pending');
  assert.equal(assignmentStats([student],[11,12],[answer],rows)[0].status,'submitted');
});

test('list, detail, monitoring and grading navigation use the same course roster', async () => {
  const { GET: list } = await import('../src/app/api/teacher/assignments/route');
  const { GET: detail } = await import('../src/app/api/teacher/assignments/[id]/questions/route');
  const { GET: nav } = await import('../src/app/api/teacher/assignments/[id]/nav/route');
  const { GET: monitor } = await import('../src/app/api/teacher/assignments/[id]/monitor/route');
  const { GET: student } = await import('../src/app/api/teacher/assignments/[id]/students/[studentId]/route');
  const ctx = { params:Promise.resolve({ id:'94' }) };
  const roster = (await (await detail(request('/',{}),ctx)).json()).data;
  const listed = (await (await list(request('/',{}))).json()).data.find((row:{id:number}) => row.id===94);
  const queue = (await (await nav(request('/',{}),ctx)).json()).data.queue;
  const monitoring = (await (await monitor(request('/',{}),ctx)).json()).data.rows;
  assert.deepEqual(roster.submissions.map((s:{student_id:number})=>s.student_id),[3]);
  assert.equal(listed.course.name, 'Course A');
  assert.equal(listed.graded_count,1);
  assert.equal(roster.stats.graded_count,listed.graded_count);
  assert.deepEqual(queue.map((s:{studentId:number})=>s.studentId),[3]);
  assert.equal(queue[0].status,'completed');
  assert.deepEqual(monitoring.map((s:{studentId:number})=>s.studentId),[3]);
  const other = await student(request('/',{}),{ params:Promise.resolve({ id:'94',studentId:'4' }) });
  assert.equal(other.status,403);
});

test('resubmission invalidates the previous subjective score until graded again', async () => {
  const { POST } = await import('../src/app/api/student/assignments/submit/route');
  sql.run("UPDATE assignment SET allow_resubmit=1,end_time='2099-01-01' WHERE id=95");
  const count = () => getDb().get<{n:number}>(rawSql.raw("SELECT count(*) n FROM grading_task WHERE assignment_id=95 AND status='completed'"))!.n;
  assert.equal(count(),1);
  const response = await POST(studentRequest({ assignment_id:95, answers:[{question_id:113,student_answer:'new submission'}] }));
  assert.equal(response.status,200);
  assert.equal(count(),0);
});

test('local drafts are per user and ignore unrelated or malformed fields', async () => {
  const { draftKeyFor, restoreDraft } = await import('../src/lib/student-assignment');
  assert.notEqual(draftKeyFor(3,21),draftKeyFor(4,21));
  assert.notEqual(draftKeyFor(3,21),draftKeyFor(3,22));
  const server = {11:'A',12:'B'};
  assert.deepEqual(restoreDraft([11,12],server,'{"11":"","12":false,"13":"foreign"}'),{11:'',12:'B'});
  assert.deepEqual(restoreDraft([11,12],server,'{'),server);
});

test('AI option maps and legacy arrays both produce usable choices', async () => {
  const { choiceOptions } = await import('../src/lib/student-assignment');
  assert.deepEqual(choiceOptions('{"B":"two","A":"one"}'),[{key:'A',text:'A、one'},{key:'B',text:'B、two'}]);
  assert.deepEqual(choiceOptions(['A.one','B.two']),['A.one','B.two']);
  assert.deepEqual(choiceOptions({template:{}}),[]);
  assert.deepEqual(choiceOptions('bad'),[]);
});

test('student list and detail show the same published zero and ignore superseded marks', async () => {
  const { GET:list } = await import('../src/app/api/student/assignments/route');
  const { GET:detail } = await import('../src/app/api/student/assignments/[id]/route');
  const ctx = {params:Promise.resolve({id:'94'})};
  const work = async () => (await (await detail(studentRequest({}),ctx)).json()).data;
  const item = async () => (await (await list(studentRequest({}))).json()).data.find((a:{id:number})=>a.id===94);
  assert.equal((await work()).my_score,null);
  assert.equal((await work()).questions[0].answer,null);
  assert.equal((await item()).my_score,undefined);
  sql.run("UPDATE assignment SET grades_published=1 WHERE id=94; UPDATE grading_task SET teacher_override_score=0 WHERE assignment_id=94");
  assert.equal((await work()).my_score,0);
  assert.equal((await item()).my_score,0);
  assert.equal((await work()).questions[0].answer,'A');
  sql.run("UPDATE grading_task SET status='superseded' WHERE assignment_id=94");
  assert.equal((await work()).my_score,null);
  assert.equal((await item()).status,'submitted');
});

test('draft assignments and other classes stay outside the student detail view', async () => {
  const { GET } = await import('../src/app/api/student/assignments/[id]/route');
  const read = (id:string) => GET(studentRequest({}),{params:Promise.resolve({id})});
  assert.equal((await read('22')).status,404);
  sql.run("INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time) VALUES(991,1,1,'hidden','[11]','draft','2020-01-01','2099-01-01')");
  assert.equal((await read('991')).status,404);
});

test('incomplete or duplicate submissions cannot replace a saved draft', async () => {
  const { POST } = await import('../src/app/api/student/assignments/submit/route');
  sql.run("INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time) VALUES(992,1,1,'draft-test','[11,113]','published','2020-01-01','2099-01-01')");
  const row = {question_id:11,student_answer:'B'};
  const send = (answers: typeof row[], save_only=false) => POST(studentRequest({assignment_id:992,answers,save_only}));
  assert.equal((await send([row],true)).status,200);
  assert.equal((await send([row])).status,400);
  assert.equal((await send([row,row])).status,400);
  sql.run("UPDATE assignment SET status='closed' WHERE id=992");
  assert.equal((await send([{...row,student_answer:'A'}],true)).status,400);
  assert.equal(getDb().get<{student_answer:string}>(rawSql.raw('SELECT student_answer FROM answer WHERE assignment_id=992'))!.student_answer,'B');
});

test('retrieval finds a late passage after the first 60 materials and produces an authorized deep link', async () => {
  const { courseEvidence } = await import('../src/lib/ai/course-context');
  sql.run(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<65)
    INSERT INTO learning_material(course_id,teacher_id,title,type,content)
    SELECT 1,1,'排序入门','document','插入排序' FROM n;
    INSERT INTO learning_material(id,course_id,teacher_id,title,type,content)
    VALUES(7001,1,1,'排序补充','document','${'一般说明'.repeat(1700)}拓扑排序与有向无环图'),
          (7002,2,2,'拓扑排序与有向无环图','document','foreign-material');`);
  const actor = { userId:3, role:'student' as const, classId:1, studentLevel:null, username:'student-one' };
  const evidence = await courseEvidence(actor,'拓扑排序与有向无环图');
  assert.match(evidence.context,/拓扑排序与有向无环图/);
  assert.match(evidence.links,/material_id=7001/);
  assert.doesNotMatch(evidence.links,/7002/);
  assert.doesNotMatch(evidence.context,/foreign-material/);
  assert.equal((await courseEvidence(actor,'unrelatedqueryxyz')).links,'');
});

test('assistant response persists its course references with the answer', async t => {
  const { POST } = await import('../src/app/api/ai/assistant/route');
  t.mock.method(globalThis,'fetch',async () => Response.json({choices:[{message:{content:'synthetic reply'},finish_reason:'stop'}]}));
  const response = await POST(studentRequest({message:'归并排序'}));
  const { data } = await response.json();
  assert.equal(response.status,200);
  assert.match(data.reply,/student\/learn\?material_id=/);
  const saved = getDb().get<{content:string}>(rawSql`SELECT content FROM qa_message WHERE session_id=${data.session_id} AND role='assistant'`);
  assert.equal(saved?.content,data.reply);
});

test('streaming response sends exactly the reference links stored in history', async t => {
  const { POST } = await import('../src/app/api/ai/assistant/stream/route');
  const { readAssistantStream } = await import('../src/lib/ai/assistant-stream');
  t.mock.method(globalThis,'fetch',async () => new Response(
    'data: {"choices":[{"delta":{"content":"synthetic stream"}}]}\n\ndata: [DONE]\n\n',
    {headers:{'Content-Type':'text/event-stream'}}));
  const res = await POST(studentRequest({message:'归并排序'}));
  let text = '';
  const state = await readAssistantStream(res.body!, delta => { text += delta; });
  assert.equal(state.error,null);
  assert.match(text,/synthetic stream/);
  assert.match(text,/student\/learn\?material_id=/);
  const saved = getDb().get<{content:string}>(rawSql`SELECT content FROM qa_message WHERE session_id=${state.sessionId} AND role='assistant'`);
  assert.equal(saved?.content,text);
});

test('exam entry is roster-bound, resumes once and closes at the stored deadline', async () => {
  const { POST } = await import('../src/app/api/student/exams/[id]/start/route');
  const { GET: details } = await import('../src/app/api/student/exams/[id]/route');
  const { GET: list } = await import('../src/app/api/student/exams/route');
  const ctx = { params: Promise.resolve({ id: '971' }) };
  sql.run("INSERT INTO exam(id,course_id,teacher_id,title,time_mode,status,start_at,end_at,question_ids) VALUES(971,1,1,'Window','window','scheduled','2020-01-01','2099-01-01','[11]')");
  assert.equal((await details(studentRequest({}),ctx)).status,403);
  sql.run("INSERT INTO exam_enroll(exam_id,student_id) VALUES(971,3)");
  const enter = async () => POST(studentRequest({}),ctx);
  const [first,second] = await Promise.all([enter(),enter()]);
  const attempt = (await first.json()).attempt;
  assert.ok(Date.parse(attempt.deadline)>Date.now());
  assert.deepEqual((await second.json()).attempt,attempt);
  sql.run("UPDATE exam_attempt SET deadline='2020-01-01' WHERE exam_id=971");
  assert.equal((await enter()).status,400);
  assert.equal((await (await details(studentRequest({}),ctx)).json()).can_start,false);
  const rows = (await (await list(studentRequest({}))).json()).exams;
  assert.equal(rows.find((e: { id: number }) => e.id === 971).state,'closed');
});

test('course attendance isolates the roster, protects the code and preserves the first sign time', async () => {
  const { GET, POST } = await import('../src/app/api/attendance/route');
  const req = (userId:number, body?:object) => new NextRequest('http://localhost/api/attendance?course_id=1', {
    method:body?'POST':'GET',
    headers:{ Authorization:'Bearer '+jwt.sign({userId,role:userId<3?'teacher':'student'},SECRET) },
    body:body?JSON.stringify(body):undefined,
  });
  const start = { action:'start',courseId:1,minutes:5,coded:true };
  const post = (userId:number,body:object)=>POST(req(userId,body));
  assert.equal((await post(2,start)).status,403);
  assert.equal((await post(3,start)).status,403);
  assert.equal((await post(1,{...start,minutes:0})).status,400);
  const opened = await post(1,start);
  assert.equal(opened.status,200);
  const sessionId = (await opened.json()).id;
  assert.equal((await post(1,start)).status,409);
  const view = async (id:number)=>(await (await GET(req(id))).json()).sessions;
  const round = (await view(1))[0];
  assert.match(round.code,/^[0-9]{6}$/);
  assert.equal(round.members.length,1);
  assert.equal((await view(4)).length,0);
  const learner = (await view(3))[0];
  assert.equal(learner.code,undefined);
  assert.equal(learner.members,undefined);
  const sign = {action:'sign',sessionId,code:round.code};
  assert.equal((await post(4,sign)).status,403);
  assert.equal((await post(3,{...sign,code:'000000'})).status,400);
  const first = await post(3,sign);
  assert.equal(first.status,200);
  const time = (await first.json()).signedAt;
  assert.ok(time>0);
  assert.equal((await (await post(3,sign)).json()).signedAt,time);
  assert.equal((await view(1))[0].members[0].signedAt,time);
  assert.equal((await post(2,{action:'end',sessionId})).status,403);
  assert.equal((await post(1,{action:'end',sessionId})).status,200);
  assert.equal((await view(1))[0].code,null);
  const simple = { ...start,coded:false };
  const next = (await (await post(1,simple)).json()).id;
  assert.equal((await post(3,{action:'sign',sessionId:next})).status,200);
  await post(1,{action:'end',sessionId:next});
  const late = (await (await post(1,simple)).json()).id;
  sql.run('UPDATE attendance_session SET ends_at=1 WHERE id='+late);
  assert.equal((await post(3,{action:'sign',sessionId:late})).status,409);
  assert.equal(getDb().get(rawSql.raw("SELECT count(*) n FROM notification WHERE link='/student/attendance' AND user_id=3")).n,3);
  const fourth = (await (await post(1,start)).json()).id;
  const validCode = (await view(1))[0].code;
  try {
    sql.run('UPDATE user SET class_id=2 WHERE id=3');
    assert.equal((await view(3)).length,0);
    assert.equal((await post(3,{action:'sign',sessionId:fourth,code:validCode})).status,403);
  } finally {
    sql.run('UPDATE user SET class_id=1 WHERE id=3');
  }
  for (let n=0;n<5;n++) {
    assert.equal((await post(3,{action:'sign',sessionId:fourth,code:'000000'})).status,400);
  }
  assert.equal((await post(3,{action:'sign',sessionId:fourth,code:validCode})).status,429);
  assert.equal((await view(1))[0].members[0].signedAt,null);
});

test('classroom draw, buzz, poll, quiz, teams and once-only points', async () => {
  const {GET, POST}=await import('../src/app/api/classroom/route');
  sql.run("INSERT INTO user(id,username,real_name,role,class_id) VALUES (791,'s791','Two','student',1),(792,'s792','Three','student',1)");
  const req=(userId:number,body?:object)=>new NextRequest('http://localhost/api/classroom?course_id=1',{
    method:body?'POST':'GET',headers:{Authorization:'Bearer '+jwt.sign({userId,role:userId<3?'teacher':'student'},SECRET)},
    body:body?JSON.stringify(body):undefined,
  });
  const send=(uid:number,body:object)=>POST(req(uid,body));
  const list=async(uid:number)=>(await (await GET(req(uid))).json()).activities;
  const create=async(kind:string)=>{
    const res=await send(1,{action:'create',kind,title:'Test',courseId:1,minutes:5,options:['A','B'],answer:0,teams:2});
    assert.equal(res.status,200);
    return (await res.json()).id;
  };
  const end=(id:number)=>send(1,{action:'end',id});
  const draw=await create('draw');
  assert.equal((await list(1))[0].members.filter((m:{response:string})=>m.response).length,1);
  assert.equal((await send(2,{id:draw,action:'end'})).status,403);
  const buzz=await create('buzz');
  const reply=(uid:number,id:number,value='0')=>send(uid,{action:'respond',id,value});
  assert.equal((await list(4)).length,0);
  assert.equal((await reply(4,buzz)).status,403);
  const race=await Promise.all([reply(3,buzz),reply(791,buzz)]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  const winner=race[0].ok?3:791;
  const award={action:'award',id:buzz,studentId:winner};
  assert.equal((await send(2,award)).status,403);
  assert.equal((await send(1,award)).status,200);
  assert.equal((await send(1,award)).status,200);
  assert.equal(getDb().get(rawSql.raw("SELECT COUNT(*) n FROM points_ledger WHERE idempotency_key LIKE 'classroom:%'")).n,1);
  const poll=await create('poll');
  assert.equal((await reply(3,poll,'9')).status,400);
  assert.equal((await reply(3,poll)).status,200);
  assert.equal((await reply(3,poll)).status,409);
  await end(poll);
  assert.equal((await reply(791,poll)).status,409);
  const quiz=await create('quiz');
  assert.equal((await list(3))[0].answer,null);
  assert.equal((await reply(3,quiz)).status,200);
  assert.equal((await send(1,{action:'publish',id:quiz})).status,409);
  await end(quiz);
  assert.equal((await list(3))[0].answer,null);
  assert.equal((await send(1,{action:'publish',id:quiz})).status,200);
  assert.equal((await list(3))[0].answer,0);
  const group=await create('group');
  const members=(await list(1))[0].members;
  const pair=members.filter((m:{team:number})=>m.team===1);
  assert.equal(pair.length,2);
  assert.equal((await reply(pair[0].studentId,group,'result')).status,200);
  assert.equal((await reply(pair[1].studentId,group,'again')).status,409);
  const other=members.find((m:{team:number})=>m.team===2);
  assert.equal((await list(other.studentId))[0].members.length,1);
  assert.equal((await list(other.studentId))[0].members[0].response,null);
  await end(group);
});

test('mixed assignment keeps publication order, review score and visibility through release', async t=>{
  const {POST:create} = await import('../src/app/api/teacher/assignments/route');
  const {POST:submit} = await import('../src/app/api/student/assignments/submit/route');
  const {GET:teacherView} = await import('../src/app/api/teacher/assignments/[id]/questions/route');
  const {GET:studentView} = await import('../src/app/api/student/assignments/[id]/route');
  const {POST:publish} = await import('../src/app/api/teacher/assignments/[id]/publish-grades/route');
  const {POST:review} = await import('../src/app/api/teacher/assignments/grade/override/route');
  sql.run(`INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
    VALUES(1113,1,1,'short_answer','medium','Synthetic review question','fixture',20)`);
  const response = await create(request('/',{
    title:'Mixed review',course_id:1,question_ids:[1113,11],question_scores:{1113:70,11:30},
    start_time:'2020-01-01',end_time:'2099-01-01',total_score:100,
  }));
  assert.equal(response.status,200);
  const id = (await response.json()).data.id;
  const params = {params:Promise.resolve({id:String(id)})};
  const readWork = async ()=>(await (await studentView(studentRequest({}),params)).json()).data;
  const work = (await (await teacherView(request('/',{}),params)).json()).data;
  assert.deepEqual(work.questions.map((q:{id:number})=>q.id),[1113,11]);
  assert.deepEqual((await readWork()).questions.map((q:{id:number})=>q.id),[1113,11]);
  const result = await submit(studentRequest({assignment_id:id,answers:[
    {question_id:1113,student_answer:'synthetic text'},
    {question_id:11,student_answer:'B'},
  ]}));
  assert.equal(result.status,200);
  assert.equal((await publish(request('/',{}),params)).status,409);
  const calls = provider(t,{total_score:35,full_score:70,dimension_scores:{
    knowledge_accuracy:50,logic_completeness:50,expression_clarity:50,expansion:0,
  },annotations:[],unmastered_knowledge_ids:[],error_type:'incomplete',overall_comment:'Fixture'});
  const graded = await batchGrade(request('/api/ai/grade/batch',{assignment_id:id,student_id:3}));
  assert.equal(graded.status,200);
  assert.equal(calls(),1);
  const task = getDb().get<{id:number,full_score:number}>(rawSql.raw(
    `SELECT id,full_score FROM grading_task WHERE assignment_id=${Number(id)} AND student_id=3 AND question_id=1113 AND status='completed'`
  ));
  assert.equal(task?.full_score,70);
  assert.equal((await review(request('/',{grading_task_id:task.id,override_score:42}))).status,200);
  assert.equal((await readWork()).my_score,null);
  assert.equal((await publish(request('/',{}),params)).status,200);
  assert.equal((await readWork()).my_score,42);
});

test('question search is literal, scoped and counted before pagination, including type aliases',async()=>{
  const {GET}=await import('../src/app/api/teacher/questions/bank/route');
  sql.run(`INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
    VALUES (2011,1,1,'multi_choice','easy','Search fixture % 1','A',4),
      (2012,1,1,'multiple_choice','easy','Search fixture % 2','A',4),
      (2013,2,2,'multiple_choice','easy','Search fixture % 3','A',4),
      (2014,1,1,'multiple_choice','easy','Search fixture extra','A',4)`);
  const search=(page:number)=>GET(request('/api/teacher/questions/bank?question_type=multi_choice&q=SEARCH+fixture+%25&pageSize=1&page='+page,{}));
  const first=(await (await search(1)).json()).data;
  const second=(await (await search(2)).json()).data;
  assert.deepEqual([first.total,second.total],[2,2]);
  assert.deepEqual([first.questions[0].id,second.questions[0].id].sort(),[2011,2012]);
  assert.equal((await search(0)).status,400);
  assert.equal((await GET(new NextRequest('http://localhost/api/teacher/questions/bank?q=fixture'))).status,401);
});

test('practice checks current course membership before requesting questions',async t=>{
  const {POST}=await import('../src/app/api/student/practice/generate/route');
  const calls=provider(t,[item,item,item]);
  assert.equal((await POST(studentRequest({knowledge_point_id:2}))).status,404);
  assert.equal(calls(),0);
});

test('practice rejects incomplete batches and invalid keys',async t=>{
  const {POST}=await import('../src/app/api/student/practice/generate/route');
  provider(t,[{...item,answer:'Z'}]);
  assert.equal((await POST(studentRequest({knowledge_point_id:1}))).status,502);
});

test('practice accepts one submission, checks class again and keeps solutions private until grading',async t=>{
  const {POST}=await import('../src/app/api/student/practice/generate/route');
  const {POST:submit}=await import('../src/app/api/student/practice/submit/route');
  provider(t,[item,{...item,content:'Synthetic second'},{...item,content:'Synthetic third'}]);
  const response=await POST(studentRequest({knowledge_point_id:1}));
  assert.equal(response.status,200);
  const data=(await response.json()).data;
  assert.ok(data.questions.every((q:object)=>!('answer' in q || 'analysis' in q)));
  const attempt=()=>submit(studentRequest({practice_id:data.practice_id,
    answers:[0,1,2].map(index=>({index,student_answer:'A'}))}));
  sql.run('UPDATE user SET class_id=2 WHERE id=3');
  try {assert.equal((await attempt()).status,403);}
  finally {sql.run('UPDATE user SET class_id=1 WHERE id=3');}
  const result=await attempt();
  assert.equal(result.status,200);
  assert.equal((await result.json()).data.correct_count,3);
  assert.equal((await attempt()).status,404);
});

test('malformed AI analysis cannot overwrite a review record',async t=>{
  const {POST}=await import('../src/app/api/ai/analyze-error/route');
  sql.run(`INSERT INTO error_book(id,student_id,knowledge_point_id,question_id,correct_answer,error_analysis)
    VALUES(9931,3,1,11,'A','unchanged')`);
  provider(t,{error_analysis:'invalid',similar_questions:[]});
  assert.equal((await POST(studentRequest({error_book_id:9931}))).status,502);
  const record=getDb().get<{value:string}>(rawSql.raw('SELECT error_analysis as value FROM error_book WHERE id=9931'));
  assert.equal(record?.value,'unchanged');
});

test('analytics scope respects class, course, reading activity, actual scores and reviews',async()=>{
  const {GET}=await import('../src/app/api/teacher/analytics/route');
  const query=(params:string)=>GET(new NextRequest('http://localhost/api/teacher/analytics?'+params,{headers:request('/',{}).headers}));
  assert.equal((await query('course_id=2')).status,403);
  sql.run("INSERT INTO class(id,major_id,name) VALUES(973,1,'Unrelated class')");
  assert.equal((await query('class_id=973')).status,403);
  sql.run(`INSERT INTO class(id,major_id,name) VALUES(974,1,'Analytics class');
    INSERT INTO user(id,username,real_name,role,class_id) VALUES(974,'scope-student','Scope student','student',974);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(971,'New course',1,974),(972,'Empty course',1,974);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(971,971,'New topic');
    INSERT INTO learning_material(id,course_id,teacher_id,title,type) VALUES(971,971,1,'Sample','document');
    INSERT INTO learning_behavior_log(student_id,material_id,watch_duration,is_completed) VALUES(974,971,42,1),(4,971,90,1);
    INSERT INTO error_book(id,student_id,knowledge_point_id,correct_answer) VALUES(9971,974,971,'A'),(9972,4,971,'A');`);
  const read=async(params:string)=>(await (await query(params)).json()).data;
  const course=await read('course_id=971');
  assert.equal(course.readingStats.totalReadonlySeconds,42);
  assert.equal(course.overview.totalErrors,1);
  assert.deepEqual(course.trendData.weeks,[]);
  assert.equal(course.overview.totalStudents,1);
  sql.run(`INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(971,971,971,'single_choice','medium','Demo','A',10);
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
      VALUES(971,971,1,'Scope assessment','[971]','published','2026-01-01','2026-01-02');
    INSERT INTO answer(id,assignment_id,student_id,question_id,student_answer,is_submitted) VALUES(971,971,974,971,'B',1);
    INSERT INTO grading_task(answer_id,assignment_id,student_id,question_id,knowledge_point_id,full_score,question_type,total_score,teacher_override_score,status)
      VALUES(971,971,974,971,971,10,'single_choice',8,0,'completed')`);
  const updated=await read('course_id=971');
  assert.deepEqual(updated.trendData.classAvg,[0]);
  assert.equal(updated.overview.avgScore,0);
  sql.run('UPDATE answer SET returned=1 WHERE id=971');
  assert.deepEqual((await read('course_id=971')).trendData.weeks,[]);
  const first=await read('course_id=972');
  const whole=await read('class_id=974');
  assert.equal(whole.readingStats.totalReadonlySeconds-first.readingStats.totalReadonlySeconds,42);
  assert.equal(whole.overview.totalErrors-first.overview.totalErrors,1);
});

test('review analysis can be reopened without buying another response or resetting mastery',async t=>{
  const {POST}=await import('../src/app/api/ai/analyze-error/route');
  const {GET}=await import('../src/app/api/student/errors/route');
  sql.run(`INSERT INTO error_book(id,student_id,knowledge_point_id,question_id,correct_answer,review_status)
    VALUES(9932,3,1,11,'A','mastered')`);
  const calls=provider(t,{error_analysis:'Explanation',knowledge_explanation:'Review',learning_suggestion:'Try again',
    similar_questions:[item,{...item,content:'Synthetic 2'}]});
  const before=countRows('question');
  for(let i=0;i<2;i++)assert.equal((await POST(studentRequest({error_book_id:9932}))).status,200);
  assert.equal(calls(),1);
  assert.equal(countRows('question'),before+2);
  const list=await (await GET(studentRequest({}))).json();
  const row=list.data.find((r:{id:number})=>r.id===9932);
  assert.equal(row.review_status,'mastered');
  assert.equal(row.aiAnalysis.similar_questions.length,2);
});

test('question updates validate the final course and topic together, including partial edits',async()=>{
  const {PUT}=await import('../src/app/api/teacher/questions/bank/route');
  const bank='/api/teacher/questions/bank';
  sql.run(`INSERT INTO course(id,name,teacher_id,class_id) VALUES(991,'Alternative course',1,1);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(991,991,'Alternative point')`);
  const created=await bankSave(request(bank,{...item,knowledge_point_id:1,course_id:1,source:'ai'}));
  assert.equal(created.status,200);
  const {id}= (await created.json()).data;
  const patch=(fields:Record<string,unknown>)=>PUT(request(bank,{id,...fields}));
  assert.equal((await patch({knowledge_point_id:991})).status,400);
  assert.equal((await patch({course_id:991})).status,400);
  assert.equal((await patch({knowledge_point_id:2})).status,403);
  assert.equal((await patch({knowledge_point_id:999999})).status,404);
  assert.equal((await patch({options:{A:'Only'}})).status,400);
  assert.equal((await patch({answer:'Z'})).status,400);
  assert.equal((await patch({is_active:false})).status,400);
  const edited=await patch({analysis:'Updated analysis'});
  assert.equal(edited.status,200);
  const row=(await edited.json()).data;
  assert.equal(row.knowledge_point_id,1);
  assert.equal(row.course_id,1);
  assert.deepEqual(row.options,item.options);
  assert.equal(row.source,'ai');
  assert.equal((await patch({course_id:991,knowledge_point_id:991})).status,200);
});

test('notifications scope search, counts, paging and read operations to the signed-in account', async () => {
  const { GET, POST } = await import('../src/app/api/notifications/route');
  const list = (query = '') => GET(new NextRequest('http://localhost/api/notifications' + query, {
    headers: studentRequest({}).headers,
  }));
  sql.run(`INSERT INTO notification(id,user_id,type,title,content) VALUES
    (80001,3,'system','Oldest','Needle 100%'),(80002,4,'system','Foreign','Needle 100%');
    WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<31)
    INSERT INTO notification(user_id,type,title) SELECT 3,'system','New '||x FROM n;`);
  assert.equal((await GET(new NextRequest('http://localhost/'))).status,401);
  const first = await (await list()).json();
  assert.equal(first.data.length,30);
  assert.ok(first.unread>=32);
  const match = await (await list('?q=needle%20100%25')).json();
  assert.equal(match.total,1);
  assert.equal(match.data[0].id,80001);
  assert.equal(match.unread,first.unread);
  assert.equal((await (await list('?page=3&pageSize=12')).json()).data[7].id,80001);
  assert.equal((await list('?page=-1')).status,400);
  for (const body of [{}, {all:'false'}, {id:80001,all:true}, {id:true}]) {
    assert.equal((await POST(studentRequest(body))).status,400);
  }
  assert.equal((await POST(studentRequest({id:80002}))).status,403);
  assert.equal((await POST(studentRequest({all:true,viewerId:4}))).status,403);
  for (let i=0;i<2;i++) assert.equal((await POST(studentRequest({id:80001}))).status,200);
  assert.equal((await (await list()).json()).unread,first.unread-1);
  assert.equal((await POST(studentRequest({all:true}))).status,200);
  assert.equal((await (await list()).json()).unread,0);
  const other = new NextRequest('http://localhost/api/notifications?q=Foreign', {
    headers:{ Authorization:'Bearer '+jwt.sign({userId:4,role:'student'},SECRET) },
  });
  assert.equal((await (await GET(other)).json()).data[0].read,false);
});

test('personal reports exclude unpublished and other teachers’ work and respect overridden zero', async t => {
  const { POST } = await import('../src/app/api/ai/report/route');
  sql.run(`INSERT INTO user(id,username,real_name,role,class_id) VALUES(3901,'report-only','PRIVATE-NAME','student',1);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(3901,'B private',2,1);
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,grades_published,start_time,end_time)
      VALUES(3901,1,1,'personal','[11]','published',0,'2026-01-01','2026-02-01'),(3902,3901,2,'foreign','[12]','published',1,'2026-01-01','2026-02-01');
    INSERT INTO answer(id,assignment_id,student_id,question_id,is_submitted) VALUES(3901,3901,3901,11,1),(3902,3902,3901,12,1);
    INSERT INTO grading_task(answer_id,assignment_id,student_id,question_id,knowledge_point_id,full_score,total_score,teacher_override_score,status,question_type)
      VALUES(3901,3901,3901,11,1,10,9,0,'completed','single_choice'),(3902,3902,3901,12,2,10,10,NULL,'completed','single_choice');`);
  let sent = '';
  const calls = provider(t,'建议',body => { sent = JSON.stringify(body); });
  const run = () => POST(request('/api/ai/report',{student_id:3901}));
  assert.equal((await POST(request('/api/ai/report',{student_id:999999}))).status,403);
  assert.equal((await run()).status,409);
  assert.equal(calls(),0);
  sql.run('UPDATE assignment SET grades_published=1 WHERE id=3901');
  const result = await run();
  assert.equal(result.status,200);
  assert.equal((await result.json()).data.avg,0);
  assert.equal(calls(),1);
  assert.equal(sent.includes('PRIVATE-NAME'),false);
});
test('exam advice uses only released topic counts, caches repeats and rejects changes during generation', async t => {
  const {POST} = await import('../src/app/api/student/exams/[id]/result/route');
  const ctx = {params:Promise.resolve({id:'3902'})};
  sql.run(`INSERT INTO exam(id,course_id,teacher_id,title,start_at,question_ids,status,grades_published)
      VALUES(3902,1,1,'private exam','2020-01-01','[11]','closed',1);
    INSERT INTO exam_enroll(id,exam_id,student_id) VALUES(3902,3902,3);
    INSERT INTO exam_attempt(id,exam_id,enroll_id,student_id,status,started_at,deadline)
      VALUES(3902,3902,3902,3,'submitted','2020-01-01','2020-01-02');
    INSERT INTO exam_answer(id,attempt_id,exam_id,student_id,question_id,student_answer)
      VALUES(3902,3902,3902,3,11,'PRIVATE ANSWER');
    INSERT INTO exam_grading(exam_id,answer_id,student_id,question_id,knowledge_point_id,question_type,full_score,total_score,status)
      VALUES(3902,3902,3,11,1,'single_choice',10,2,'completed');`);
  const run = () => POST(studentRequest({}),ctx);
  const other = new NextRequest('http://localhost/',{headers:{Authorization:'Bearer '+jwt.sign({userId:4,role:'student'},SECRET)}});
  assert.equal((await POST(other,ctx)).status,403);
  let count = 0;
  let payload = '';
  t.mock.method(globalThis,'fetch',async (_url:unknown, options:RequestInit)=>{
    count++;
    payload = JSON.parse(String(options.body)).messages[1].content;
    if (count===2) sql.run("UPDATE exam SET grades_published=0 WHERE id=3902");
    return Response.json({choices:[{message:{content:'练习建议'},finish_reason:'stop'}]});
  });
  assert.equal((await (await run()).json()).advice,'练习建议');
  assert.deepEqual(JSON.parse(payload),[{知识点:'Knowledge A',失分题数:1}]);
  assert.equal((await run()).status,200);
  assert.equal(count,1);
  sql.run("UPDATE exam_grading SET teacher_override_score=3 WHERE exam_id=3902");
  assert.equal((await run()).status,409);
  assert.equal((await run()).status,409);
  assert.equal(count,2);
});

test('background exam grading waits for teacher review, handles invalid output and preserves an override', async t=>{
  const { POST:submit }=await import('../src/app/api/student/exams/[id]/submit/route');
  const { POST:publish }=await import('../src/app/api/teacher/exams/[id]/publish-grades/route');
  const { POST:review }=await import('../src/app/api/teacher/exams/[id]/grading/route');
  const { GET:result }=await import('../src/app/api/student/exams/[id]/result/route');
  const ctx={params:Promise.resolve({id:'9925'})};
  sql.run(`INSERT INTO exam(id,course_id,teacher_id,title,status,start_at,question_ids,total_score)
      VALUES(9925,1,1,'background','active','2020-01-01','[11,9925,9926,9927]',40);
    INSERT INTO exam_enroll(id,exam_id,student_id) VALUES(9925,9925,3);
    INSERT INTO exam_attempt(id,exam_id,enroll_id,student_id,started_at,deadline) VALUES(9925,9925,9925,3,'2020-01-01','2099-01-01');`);
  for(const id of [9925,9926,9927]) sql.run("INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score) VALUES("+id+",1,1,'short_answer','medium','sample','reference',10)");
  let calls=0;
  const started=Promise.withResolvers<void>();
  const release=Promise.withResolvers<void>();
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    if(calls===1){ started.resolve(); await release.promise; }
    const output=calls>2?{}:{total_score:7,full_score:10,dimension_scores:{knowledge_accuracy:70,logic_completeness:70,expression_clarity:70,expansion:0},annotations:[],unmastered_knowledge_ids:[],error_type:'',overall_comment:'Synthetic'};
    return Response.json({choices:[{message:{content:JSON.stringify(output)},finish_reason:'stop'}]});
  });
  const send=()=>submit(studentRequest({answers:[11,9925,9926,9927].map(question_id=>({question_id,student_answer:'synthetic'}))}),ctx);
  const records=()=>getDb().all<{id:number;status:string;total_score:number|null}>(rawSql.raw('SELECT id,status,total_score FROM exam_grading WHERE exam_id=9925 ORDER BY question_id'));
  assert.equal((await send()).status,200);
  assert.equal(calls,0);
  assert.equal((await send()).status,400);
  assert.equal(records().filter(r=>r.status==='queued').length,4);
  sql.run("UPDATE exam SET status='closed' WHERE id=9925");
  const publishNow=()=>publish(request('/',{}),ctx);
  assert.equal((await publishNow()).status,409);
  const running=processExamGradingJobs();
  await started.promise;
  const save=(id:number,score:number)=>review(request('/',{items:[{grading_id:id,score}]}),ctx);
  try{
    await processExamGradingJobs();
    assert.equal(calls,1);
    assert.equal((await save(records()[1].id,9)).status,200);
  }finally{ release.resolve(); }
  await running;
  assert.deepEqual(records().map(g=>[g.status,g.total_score]),[['completed',0],['completed',9],['pending',7],['pending',null]]);
  assert.equal((await publishNow()).status,409);
  assert.equal((await (await result(studentRequest({}),ctx)).json()).can_view,false);
  for (const g of records().slice(2)) assert.equal((await save(g.id,6)).status,200);
  assert.equal((await publishNow()).status,200);
  assert.equal((await (await result(studentRequest({}),ctx)).json()).summary.got_score,21);
});

test('submission comparison only counts the author and ignores matching peers',async()=>{
  const {submissionSimilarity}=await import('../src/services/plagiarism/checker');
  const peers=['alpha example text','alpha example text'];
  assert.equal(submissionSimilarity('独立完成的不同答案',peers),0);
  assert.equal(submissionSimilarity('alpha example text',peers),1);
});

test('regrading a topic on the same day updates one snapshot and preserves the older day',async()=>{
  const {syncMasteryFromGrading}=await import('../src/lib/mastery-sync');
  const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  sql.run(`INSERT INTO knowledge_point(id,course_id,name) VALUES(9819,1,'Daily snapshot');
    INSERT INTO knowledge_mastery_log(student_id,knowledge_point_id,mastery_rate,error_count,recorded_at)
    VALUES(3,9819,100,0,'2020-01-01'),(3,9819,50,1,'${day}')`);
  syncMasteryFromGrading({studentId:3,knowledgePointId:9819,score:0,fullScore:5,isCorrect:false});
  const logs=getDb().all<{mastery_rate:number;error_count:number}>(rawSql.raw('SELECT mastery_rate,error_count FROM knowledge_mastery_log WHERE student_id=3 AND knowledge_point_id=9819 ORDER BY recorded_at'));
  assert.deepEqual(logs.map(r=>[r.mastery_rate,r.error_count]),[[100,0],[35,2]]);
});

test('code grading retains indentation, operators and editor line breaks',async()=>{
  const {htmlToPlainText,isRichHTML}=await import('../src/lib/rich-text');
  assert.ok(isRichHTML('a<br/>b'));
  assert.equal(htmlToPlainText('<p>def f(x):<br>&nbsp;   if x &lt; 2:<br/>        return x &amp; 1</p><p>f(1)</p>'),
    'def f(x):\n    if x < 2:\n        return x & 1\nf(1)');
});

test('numeric choices are solved without the answer key before saving',async t=>{
  const q={...item,content:'10×20+20+20×5+5 等于多少？',options:{A:'435',B:'430',C:'415',D:'405'}};
  const messages:string[]=[];
  const replies=[[q],[{id:1,result:325}],[{...q,options:{...q.options,A:'325'}}],[{id:1,result:325}]];
  t.mock.method(globalThis,'fetch',async (_url:unknown, options:RequestInit)=>{
    messages.push(JSON.stringify(JSON.parse(String(options.body)).messages));
    return Response.json({choices:[{message:{content:JSON.stringify(replies.shift())},finish_reason:'stop'}]});
  });
  const run=()=>generate(request('/api/ai/generate-questions',{...payload,persist:true}));
  assert.equal((await run()).status,422);
  assert.doesNotMatch(messages[1],/435|430|415|405/);
  assert.equal((await run()).status,200);
  assert.equal(messages.length,4);
});

test('independent numeric checks handle units, ratios, precision and incompatible values',async t=>{
  const replies:unknown[]=[];
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:JSON.stringify(replies.shift())},finish_reason:'stop'}]}));
  for(const [values,result,status] of [
    [['0.3','0.4','0.5','0.6'],0.1+0.2,200],
    [['25%','50%','75%','100%'],0.5,422],
    [['1/4','1/2','3/4','1'],0.25,200],
    [['1.5 kg','2 kg','3 kg','4 kg'],2,422],
    [['1 m','50 cm','2 m','3 m'],1,200],
    [['0.33','0.67','0.75','1'],1/3,200],
    [['0.33','0.67','0.75','1'],0.34,422],
  ] as const){
    replies.push([{...item,content:'计算结果，保留两位小数',options:Object.fromEntries(values.map((s,i)=>[String.fromCharCode(65+i),s]))}],[{id:1,result}]);
    const res=await generate(request('/api/ai/generate-questions',payload));
    assert.equal(res.status,status,values.join(','));
    assert.equal(replies.length,0);
  }
});

test('pending historical imports withhold the source from both answer collections',async()=>{
  const {GET}=await import('../src/app/api/student/assignments/[id]/route');
  sql.run(`INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,source,content,answer,default_score)
    VALUES(961,1,1,'attachment','medium','historical-import','Archive','private-key-test',10);
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time,grades_published)
    VALUES(962,1,1,'Archive','[961]','published','2026-01-01','2026-12-01',0);
    INSERT INTO answer(assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at)
    VALUES(962,3,961,'private-document-test',1,'2026-10-24 00:00:00');`);
  const token=jwt.sign({userId:3,username:'student-one',role:'student',token_version:0},SECRET);
  const res=await GET(new NextRequest('http://localhost/api/student/assignments/962',{headers:{Authorization:'Bearer '+token}}),{params:Promise.resolve({id:'962'})});
  assert.equal(res.status,200);
  const {data}=await res.json();
  assert.deepEqual(data.archive,{original:null,questions:[]});
  assert.equal(data.questions[0].student_answer,null);
  assert.equal(data.answers[0].student_answer,null);
  assert.doesNotMatch(JSON.stringify(data),/private-(document|key)-test/);
});
