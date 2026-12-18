import {after,before,test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import jwt from 'jsonwebtoken';
import {NextRequest} from 'next/server';
import {initDb,getSqlite,closeDb} from '../src/storage/database/db';
import {POST as start} from '../src/app/api/student/exams/[id]/start/route';
import {POST as proctor} from '../src/app/api/student/exams/[id]/proctor/route';
import {GET as monitor} from '../src/app/api/teacher/exams/[id]/monitor/route';
import {GET as detail} from '../src/app/api/student/exams/[id]/route';
import {studentExams} from '../src/services/student-coursework';

const work=mkdtempSync(join(tmpdir(),'tl-reentry-'));
const secret=randomUUID();
before(async()=>{
  Object.assign(process.env,{JWT_SECRET:secret,DATABASE_PATH:join(work,'demo.db'),TRACINGLIGHT_SQLITE_DRIVER:'sqljs'});
  await initDb();
  getSqlite().run(`INSERT INTO user(id,username,real_name,role)
      VALUES(1,'T','T','teacher'),(2,'B','B','teacher'),(3,'S','S','student'),(4,'A','A','student');
    INSERT INTO course(id,name,teacher_id) VALUES(1,'Demo',1);`);
});
after(()=>{closeDb();rmSync(work,{recursive:true,force:true});});

function scenario(id:number) {
  getSqlite().run(`INSERT INTO exam(id,course_id,teacher_id,title,status,time_mode,start_at,end_at,question_ids,proctor_config)
      VALUES(${id},1,1,'Demo','active','window','2020-01-01','2099-01-01','[]','{"require_face":true,"allow_camera_skip":true}');
    INSERT INTO exam_enroll(id,exam_id,student_id) VALUES(${id},${id},3);`);
  const ctx={params:Promise.resolve({id:String(id)})};
  const req=(userId:number,body?:object)=>new NextRequest('http://localhost/',{
    method:body?'POST':'GET',body:JSON.stringify(body),
    headers:userId?{Authorization:'Bearer '+jwt.sign({userId},secret)}:{},
  });
  return {
    enter:(body:object,userId=3)=>start(req(userId,body),ctx),
    report:(attempt_id:number,type='heartbeat',userId=3)=>proctor(req(userId,{attempt_id,events:[{type}]}),ctx),
    detail:()=>detail(req(3),ctx),
    view:(userId=1)=>monitor(req(userId),ctx),
    row:async()=>(await (await monitor(req(1),ctx)).json()).rows[0],
  };
}

test('resume keeps the original attempt, deadline and lock counts, even after an individual extension',async()=>{
  const p=scenario(1);
  const sql=getSqlite();
  const first=(await (await p.enter({skip_camera:true})).json()).attempt;
  assert.equal(first.face_strategy,'skipped');
  assert.equal((await p.report(first.id)).status,200);
  const earlier=new Date(Date.now()-90000).toISOString();
  sql.run(`UPDATE exam_attempt SET started_at='${earlier}',fullscreen_exit_count=2 WHERE exam_id=1;
    UPDATE exam_proctor_event SET created_at='${earlier}' WHERE exam_id=1;
    UPDATE exam SET end_at='2020-01-02' WHERE id=1;`);
  assert.ok((await p.row()).heartbeat_gap_seconds>=90);
  assert.equal((await (await p.detail()).json()).can_start,true);
  assert.equal(studentExams(3).find(e=>e.id===1)?.state,'in_progress');
  for (const res of await Promise.all([p.enter({resume:true}),p.enter({resume:true})])) {
    const {attempt}=await res.json();
    assert.equal(attempt.id,first.id);
    assert.equal(attempt.deadline,first.deadline);
    assert.equal(attempt.fullscreen_exit_count,2);
    assert.equal(attempt.face_strategy,'skipped');
  }
  const row=await p.row();
  assert.equal(row.last_heartbeat_at,earlier);
  assert.equal(row.heartbeat_gap_seconds,null);
  assert.equal(row.reentry_count,1);
  assert.equal(row.recent_event.type,'reentry');
  assert.ok(row.events.at(-1).detail.gap_seconds>=90);
  assert.equal(row.attempt.risk_score,0);
  assert.equal(row.attempt.switch_count,0);
  assert.doesNotMatch(JSON.stringify(row),/student_answer/);
  assert.equal((await p.view(2)).status,403);
  sql.run("UPDATE exam_attempt SET deadline='2020-01-02' WHERE exam_id=1");
  assert.equal((await p.enter({resume:true})).status,400);
  assert.equal((await p.row()).reentry_count,1);
});

test('rolling server heartbeat records one recovery without penalties and rejects forged or unauthorized records',async()=>{
  const p=scenario(2);
  const sql=getSqlite();
  assert.equal((await p.enter({resume:true})).status,409);
  const {attempt}=await (await p.enter({skip_camera:true})).json();
  const id=attempt.id;
  assert.equal((await p.enter({resume:true},0)).status,401);
  assert.equal((await p.enter({resume:true},4)).status,403);
  assert.equal((await p.report(id,'heartbeat',4)).status,403);
  assert.equal((await p.report(id+1)).status,409);
  for (const type of ['entry','reentry','session_heartbeat','heartbeat_restored']) {
    assert.equal((await p.report(id,type)).status,400);
  }
  assert.equal((await p.report(id)).status,200);
  sql.run("UPDATE exam_proctor_event SET created_at='2020-01-01' WHERE exam_id=2 AND type='session_heartbeat'");
  for (let i=0;i<3;i++) assert.equal((await p.report(id)).status,200);
  const row=await p.row();
  assert.equal(row.recent_event.type,'heartbeat_restored');
  assert.equal(row.events.length,2);
  assert.equal(row.attempt.risk_score,0);
  assert.equal(sql.exec('SELECT count(*) FROM exam_proctor_event WHERE exam_id=2')[0].values[0][0],3);
  sql.run('UPDATE exam_enroll SET allow=0 WHERE exam_id=2');
  assert.equal((await p.enter({resume:true})).status,403);
  assert.equal((await p.report(id)).status,403);
  sql.run("UPDATE exam_enroll SET allow=1,enroll_status='absent' WHERE exam_id=2");
  assert.equal((await p.enter({resume:true})).status,403);
  sql.run("UPDATE exam_enroll SET enroll_status='enrolled' WHERE exam_id=2; UPDATE exam SET status='closed' WHERE id=2");
  assert.equal((await p.enter({resume:true})).status,403);
  assert.equal((await p.row()).reentry_count,0);
});
