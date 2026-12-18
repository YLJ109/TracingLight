import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { closeDb, getSqlite, initDb } from '../src/storage/database/db';
import { GET, POST } from '../src/app/api/teacher/assignments/[id]/operations/route';
import { GET as studentDetail } from '../src/app/api/student/assignments/[id]/route';

test('reminders and draft copies enforce current ownership, roster, release, deduplication and rollback', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'tl-assignment-ops-'));
  const prior = {...process.env};
  const secret = randomBytes(32).toString('hex');
  t.after(() => {
    closeDb();
    process.env = prior;
    rmSync(dir,{recursive:true,force:true});
  });
  Object.assign(process.env, {DATABASE_PATH:join(dir,'test.db'),TRACINGLIGHT_SQLITE_DRIVER:'sqljs',JWT_SECRET:secret});
  await initDb();
  const db = getSqlite();
  db.run(`INSERT INTO school(id,name) VALUES(1,'School');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'College');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'Major');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'A'),(2,1,'B');
    INSERT INTO user(id,username,real_name,role,class_id,is_active) VALUES
      (1,'t1','T1','teacher',NULL,1),(2,'t2','T2','teacher',NULL,1),(3,'s1','S1','student',1,1),
      (4,'s2','S2','student',2,1),(5,'s3','S3','student',1,1),(6,'s4','S4','student',1,0);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'Course A',1,1),(2,'Course B',2,2),(3,'Course C',1,2);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'P1'),(2,2,'P2'),(3,3,'P3'),(4,1,'P4');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score) VALUES
      (1,1,1,'single_choice','medium','One','A',10),(2,1,4,'single_choice','medium','Two','B',20);
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time,question_scores) VALUES
      (1,1,1,'Work','[1,2]','published','2020-01-01','2099-01-01','{"1":10,"2":20}'),
      (2,1,2,'Other','[1]','published','2020-01-01','2099-01-01',NULL),
      (3,1,1,'Draft','[1]','draft','2020-01-01','2099-01-01',NULL),
      (4,1,1,'Past','[1]','published','2020-01-01','2021-01-01',NULL),
      (5,1,1,'Future','[1]','published','2098-01-01','2099-01-01',NULL);
    INSERT INTO answer(assignment_id,student_id,question_id,is_submitted) VALUES(1,3,1,1),(1,5,1,0);`);
  const query=(sql:string)=>db.exec(sql)[0]?.values ?? [];
  const context=(id:number)=>({params:Promise.resolve({id:String(id)})});
  const req=(userId:number,body?:object)=>new NextRequest('http://localhost/api/teacher/assignments/1/operations?mode=remind',{
    method:body?'POST':'GET',
    headers:userId?{Authorization:'Bearer '+jwt.sign({userId,role:userId<=2?'teacher':'student'},secret)}:{},
    body:body?JSON.stringify(body):undefined,
  });
  const send=(body:object,id=1,actor=1)=>POST(req(actor,body),context(id));
  const remind={action:'remind'};
  assert.equal((await send(remind,1,0)).status,401);
  for (const user of [2,3]) assert.equal((await send(remind,1,user)).status,403);
  assert.equal((await send(remind,2,2)).status,403);
  for (const id of [3,4,5]) assert.equal((await send(remind,id)).status,409);
  assert.equal((await send({...remind,student_ids:[4]})).status,400);
  assert.deepEqual(await (await GET(req(1),context(1))).json(),{pending:1,count:1});
  const result=await Promise.all([send(remind),send(remind)]);
  assert.deepEqual((await Promise.all(result.map(r=>r.json()))).map(r=>r.count).sort(),[0,1]);
  assert.deepEqual(query('SELECT user_id FROM notification'),[[5]]);
  assert.deepEqual(query("SELECT count(*) FROM audit_log WHERE action='assignment_remind'"),[[1]]);
  db.run("UPDATE notification SET created_at=datetime('now','-25 hours')");
  assert.equal((await (await send(remind)).json()).count,1);
  db.run('UPDATE answer SET is_submitted=1 WHERE assignment_id=1');
  assert.equal((await send(remind)).status,409);

  const same={action:'copy',target:1,mapping:{},requestId:randomUUID(),title:'Another A'};
  const sameId=(await (await send(same)).json()).id;
  assert.deepEqual(query('SELECT question_ids FROM assignment WHERE id='+sameId),[['[1,2]']]);
  assert.deepEqual(query('SELECT count(*) FROM question'),[[2]]);

  const copy={action:'copy',target:3,mapping:{1:3,4:3},requestId:randomUUID(),title:'Draft C'};
  assert.equal((await send({...copy,target:2})).status,403);
  db.run("INSERT INTO course_listing(course_id,class_id,state) VALUES(3,2,'archived')");
  assert.equal((await send(copy)).status,403);
  db.run("UPDATE course_listing SET state='published' WHERE course_id=3; UPDATE question SET locked=1 WHERE id=1");
  assert.equal((await send(copy)).status,409);
  db.run("UPDATE question SET locked=0 WHERE id=1");
  assert.equal((await send({...copy,mapping:{1:3,4:2}})).status,400);
  assert.deepEqual(query('SELECT count(*) FROM question WHERE course_id=3'),[[0]]);
  const draft=(await (await send(copy)).json()).id;
  assert.ok(draft);
  assert.equal((await (await send(copy)).json()).id,draft);
  assert.deepEqual(query('SELECT course_id,knowledge_point_id FROM question WHERE course_id=3'),[[3,3],[3,3]]);
  const row=query('SELECT status,grades_published,allow_resubmit,question_ids,question_scores FROM assignment WHERE id='+draft)[0];
  assert.deepEqual(row.slice(0,3),['draft',0,0]);
  const [a,b]=JSON.parse(String(row[3]));
  assert.deepEqual(JSON.parse(String(row[4])),{[a]:10,[b]:20});
  assert.deepEqual(query('SELECT count(*) FROM answer WHERE assignment_id='+draft),[[0]]);
  assert.equal((await studentDetail(req(4),context(draft))).status,404);
  assert.deepEqual(query('SELECT count(*) FROM notification WHERE user_id=4'),[[0]]);
  const publish={action:'publish',start:'2020-01-01T00:00:00.000Z',end:'2099-01-01T00:00:00.000Z',title:'Published C'};
  assert.equal((await send(publish,draft,2)).status,403);
  assert.equal((await send({...publish,end:publish.start},draft)).status,400);
  assert.equal((await send(publish,draft)).status,200);
  assert.equal((await send(publish,draft)).status,409);
  assert.deepEqual(query('SELECT count(*) FROM notification WHERE user_id=4'),[[1]]);
  assert.equal((await studentDetail(req(4),context(draft))).status,200);
  assert.equal((await studentDetail(req(3),context(draft))).status,404);
});
