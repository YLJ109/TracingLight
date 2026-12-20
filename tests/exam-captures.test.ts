import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import jwt from 'jsonwebtoken';
import { sql } from 'drizzle-orm';
import { closeDb, getDb, initDb } from '../src/storage/database/db';

test('authorized exam captures are scoped, rate limited and expire in a day',async t=>{
  const cwd=process.cwd();
  const dir=mkdtempSync(join(tmpdir(),'exam-captures-'));
  const secret=randomBytes(32).toString('hex');
  Object.assign(process.env,{JWT_SECRET:secret,DATABASE_PATH:join(dir,'test.db'),TRACINGLIGHT_SQLITE_DRIVER:'sqljs'});
  try {
    await initDb();
    process.chdir(dir);
    const { POST }=await import('../src/app/api/student/exams/[id]/captures/route');
    const { GET }=await import('../src/app/api/teacher/exams/[id]/captures/route');
    const { cleanupExamCaptures, captureScope }=await import('../src/services/exam-captures');
    const db=getDb();
    const run=(query:string)=>db.run(sql.raw(query));
    for(const s of [
      "INSERT INTO user(id,username,real_name,role) VALUES(1,'t1','Demo','teacher'),(2,'t2','Demo','teacher'),(3,'s1','Demo','student'),(4,'s2','Demo','student')",
      "INSERT INTO course(id,name,teacher_id) VALUES(1,'Exam course',1)",
      "INSERT INTO exam(id,course_id,teacher_id,title,status,start_at,question_ids) VALUES(1,1,1,'Demo','active','2020-01-01','[]')",
      "INSERT INTO exam_enroll(id,exam_id,student_id) VALUES(1,1,3)",
      "INSERT INTO exam_attempt(id,exam_id,enroll_id,student_id,started_at,deadline) VALUES(1,1,1,3,'2020-01-01','2099-01-01')",
    ])run(s);
    const jpeg=await sharp({create:{width:60,height:40,channels:3,background:'teal'}}).jpeg().toBuffer();
    const ctx={params:Promise.resolve({id:'1'})};
    const auth=(userId:number)=>'Bearer '+jwt.sign({userId},secret);
    const upload=(id=3,input:Uint8Array=jpeg)=>POST(new NextRequest('http://localhost/api/student/exams/1/captures',{
      method:'POST',headers:{'content-type':'image/jpeg','x-attempt-id':'1',authorization:id?auth(id):''},body:new Uint8Array(input),
    }),ctx);
    const get=(id=1,at?:number)=>GET(new NextRequest('http://localhost/api/teacher/exams/1/captures?attempt_id=1'+(at?'&at='+at:''),{headers:{authorization:auth(id)}}),ctx);
    assert.equal((await upload(0)).status,401);
    assert.equal((await upload()).status,403);
    run(`UPDATE exam SET proctor_config='{"capture_enabled":true}'`);
    assert.equal((await upload(4)).status,403);
    assert.equal((await upload(1)).status,403);
    run('UPDATE exam_enroll SET allow=0');
    assert.equal((await upload()).status,403);
    run('UPDATE exam_enroll SET allow=1');
    assert.equal((await upload(3,new Uint8Array(409601))).status,400);
    assert.equal((await upload(3,Buffer.from([255,216,0,255,217]))).status,400);
    const [first,second]=await Promise.all([upload(),upload()]);
    assert.deepEqual([first.status,second.status].sort(),[200,429]);
    const {captured_at:at}=await (first.ok?first:second).json();
    assert.equal((await get(2,at)).status,403);
    assert.equal((await get(3,at)).status,403);
    assert.deepEqual((await (await get()).json()).captures,[at]);
    const view=await get(1,at);
    assert.equal(view.status,200);
    assert.equal(view.headers.get('content-type'),'image/jpeg');
    assert.match(view.headers.get('cache-control')||'',/no-store/);
    assert.equal((await sharp(Buffer.from(await view.arrayBuffer())).metadata()).width,60);
    run("UPDATE exam_attempt SET status='submitted'");
    assert.equal((await upload()).status,403);
    assert.equal((await get(1,at)).status,200);
    const scope=captureScope(1,1,{userId:1,role:'teacher'})!;
    assert.equal(dirname(realpathSync(scope.dir)), join(realpathSync(dir), 'data', 'cache', 'exam-captures'));
    t.mock.method(Date,'now',()=>at+86400001);
    assert.equal((await get(1,at)).status,404);
    await cleanupExamCaptures();
    const {readdirSync}=await import('node:fs');
    assert.deepEqual(readdirSync(scope.dir),[]);
  } finally {
    closeDb();
    process.chdir(cwd);
    rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
});
