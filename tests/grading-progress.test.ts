import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { initDb, closeDb, getSqlite } from '../src/storage/database/db';
import { batchGradeJob, observeActive } from '../src/lib/grading-job-client';
import { enqueueGrading, gradingChanged, processGradingJobs } from '../src/modules/jobs/grading-jobs';
import { GET } from '../src/app/api/teacher/grading-jobs/route';

const folder = mkdtempSync(join(tmpdir(),'tl-progress-'));
const secret = 'synthetic-grading-progress-test-only';
before(async () => {
  Object.assign(process.env, {JWT_SECRET:secret, DATABASE_PATH:join(folder,'test.db'),
    TRACINGLIGHT_SQLITE_DRIVER:'sqljs', AI_PROVIDER:'legacy', ZHIPU_API_KEY:''});
  await initDb();
  getSqlite().run(`INSERT INTO school(id,name) VALUES(1,'S');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'C');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'M');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'A'),(2,1,'B');
    INSERT INTO user(id,username,real_name,role,class_id) VALUES(1,'t1','t1','teacher',NULL),(2,'t2','t2','teacher',NULL),(3,'s','s','student',1);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'Course',1,1);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'Point');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score) VALUES(11,1,1,'single_choice','medium','Synthetic','A',10);
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time) VALUES(21,1,1,'Synthetic','[11]','published','2026-01-01','2026-12-31');
    INSERT INTO answer(id,assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at) VALUES(31,21,3,11,'A',1,'2026-01-02');`);
});
after(() => { closeDb(); rmSync(folder,{recursive:true,force:true}); });

const request = (query:string, id=1, signal?:AbortSignal) => GET(new NextRequest('http://localhost/api/teacher/grading-jobs?stream=1&'+query,{
  signal, headers:id?{Authorization:'Bearer '+jwt.sign({userId:id,role:id===3?'student':'teacher'},secret)}:{},
}));
async function frame(reader:ReadableStreamDefaultReader<Uint8Array>) {
  const value = new TextDecoder().decode((await reader.read()).value);
  assert.match(value,/^data: /);
  return JSON.parse(value.slice(6));
}

test('teacher SSE isolates access, emits complete snapshots and closes at terminal state', {timeout:5000}, async () => {
  const job=enqueueGrading(1,21,3);
  const query='id='+job.id;
  assert.equal((await request(query,0)).status,401);
  assert.notEqual((await request(query,3)).status,200);
  assert.equal((await request(query,2)).status,404);
  const response=await request(query);
  assert.match(response.headers.get('content-type')!,/^text\/event-stream/);
  const reader=response.body!.getReader();
  assert.equal((await frame(reader)).data.status,'queued');
  const active=(await request('active=1')).body!.getReader();
  assert.equal((await frame(active)).data.length,1);
  await processGradingJobs();
  let last=await frame(reader);
  if(last.data.status==='running') last=await frame(reader);
  assert.equal(last.data.status,'succeeded');
  assert.equal(last.data.result.graded_count,1);
  assert.ok((await reader.read()).done);
  assert.deepEqual((await frame(active)).data,[]);
  assert.ok((await active.read()).done);
  const resumed=(await request(query)).body!.getReader();
  assert.equal((await frame(resumed)).data.status,'succeeded');
  assert.ok((await resumed.read()).done);
});

test('disconnect stops subscription and roster changes revoke an already open stream', {timeout:5000}, async () => {
  getSqlite().run("UPDATE answer SET student_answer='B' WHERE id=31");
  const job = enqueueGrading(1,21,3);
  const controller = new AbortController();
  const abandoned = (await request('active=1',1,controller.signal)).body!.getReader();
  await frame(abandoned);
  controller.abort();
  assert.ok((await abandoned.read()).done);

  const reader = (await request('id='+job.id)).body!.getReader();
  assert.equal((await frame(reader)).data.status, 'queued');
  getSqlite().run('UPDATE user SET class_id=2 WHERE id=3');
  gradingChanged(1);
  assert.ok((await reader.read()).done);
  assert.equal((await request('id='+job.id)).status,404);
});

test('a dropped stream reads the receipt over GET without re-submitting', async t => {
  const actions:string[] = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'EventSource');
  class Dropped {
    onerror?: () => void;
    constructor() { queueMicrotask(() => this.onerror?.()); }
    close() {
      // EventSource.close() marks the connection closed, suppressing queued network events.
      this.onerror = undefined;
      actions.push('close');
    }
  }
  Object.defineProperty(globalThis, 'EventSource', {configurable:true,value:Dropped});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'EventSource', previous);
    else Reflect.deleteProperty(globalThis, 'EventSource');
  });
  t.mock.method(globalThis,'fetch',async (_url:string, options:RequestInit) => {
    actions.push(options.method!);
    return Response.json({success:true,data:options.method==='POST' ? {id:'abc'} :
      {id:'abc',status:'succeeded',result:{graded_count:1}}});
  });
  const result = await batchGradeJob({assignment_id:21,student_id:3}, new AbortController().signal);
  assert.equal((await result.json()).data.graded_count,1);
  assert.deepEqual(actions,['POST','close','GET']);
  const controller = new AbortController();
  const watching = observeActive(controller.signal, () => assert.fail('late update'));
  controller.abort();
  await assert.rejects(watching);
  assert.deepEqual(actions,['POST','close','GET','close']);
});
