import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { closeDb, getSqlite, initDb } from '../src/storage/database/db';
import { GET } from '../src/app/api/teacher/analytics/route';
import { GET as directory } from '../src/app/api/teacher/courses/route';

test('teaching inbox respects ownership, current roster, publication, drafts and return status', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'tl-inbox-'));
  const prior = {...process.env};
  const secret = randomBytes(32).toString('hex');
  t.after(() => {
    closeDb();
    process.env = prior;
    rmSync(dir,{recursive:true,force:true});
  });
  Object.assign(process.env, {
    DATABASE_PATH:join(dir,'test.db'), TRACINGLIGHT_SQLITE_DRIVER:'sqljs', JWT_SECRET:secret,
  });
  await initDb();
  const db = getSqlite();
  db.run(`INSERT INTO school(id,name) VALUES(1,'School');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'College');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'Major');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'A'),(2,1,'B');
    INSERT INTO user(id,username,real_name,role,class_id) VALUES
      (1,'t1','T1','teacher',NULL),(2,'t2','T2','teacher',NULL),(3,'s1','S1','student',1),(4,'s2','S2','student',2);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'Course A',1,1),(2,'Course B',2,2),(3,'Course C',1,2);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'Test');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(1,1,1,'single_choice','medium','Synthetic','A',10);
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time) VALUES
      (1,1,1,'Work','[1]','published','2020-01-01','2021-01-01'),
      (2,1,2,'Other','[1]','closed','2020-01-01','2021-01-01'),
      (3,1,1,'Draft','[1]','draft','2020-01-01','2021-01-01');
    INSERT INTO answer(id,assignment_id,student_id,question_id,is_submitted) VALUES
      (1,1,3,1,1),(2,1,4,1,1),(3,2,3,1,1),(4,3,3,1,1);`);
  const request = (query = '', id = 1) => GET(new NextRequest('http://localhost/api/teacher/analytics?' + query, {
    headers:id ? {Authorization:'Bearer '+jwt.sign({userId:id,role:id===3?'student':'teacher', token_version:0},secret)} : {},
  }));
  const list = async (query='') => (await (await request(query)).json()).data.inbox;
  const courses = (id=1) => directory(new NextRequest('http://localhost/api/teacher/courses?view=directory',{
    headers:id?{Authorization:'Bearer '+jwt.sign({userId:id,role:'teacher'},secret)}:{},
  }));
  const cards=async()=> (await (await courses()).json()).data;
  assert.equal((await courses(0)).status,401);
  assert.equal((await courses(3)).status,401);
  assert.deepEqual((await cards()).map((row:{id:number;className:string;students:number;pending:number})=>
    [row.id,row.className,row.students,row.pending]),[[1,'A',1,1],[3,'B',1,0]]);
  assert.equal((await request('',0)).status,401);
  assert.equal((await request('',3)).status,401);
  assert.equal((await request('course_id=1',2)).status,403);
  assert.equal((await request('class_id=1',2)).status,403);
  assert.deepEqual(await list('class_id=2'),[]);
  const dashboard = (await (await request()).json()).data;
  assert.deepEqual(dashboard.assignmentCompletion.map((a:{id:number}) => a.id),[1]);
  assert.deepEqual(await list(), [{id:1,title:'Work',course:'Course A',studentId:3,count:1,action:'grade'}]);
  db.run("INSERT INTO grading_task(assignment_id,student_id,answer_id,question_id,knowledge_point_id,full_score,total_score,question_type,status) VALUES(1,3,1,1,1,10,0,'single_choice','completed')");
  assert.equal((await list('course_id=1'))[0].action,'publish');
  assert.equal((await cards())[0].pending,0);
  db.run("UPDATE assignment SET review_mode='teacher_review' WHERE id=1");
  assert.equal((await list())[0].action,'review');
  db.run("UPDATE assignment SET grades_published=1 WHERE id=1");
  assert.deepEqual(await list(),[]);
  db.run("UPDATE assignment SET grades_published=0 WHERE id=1; UPDATE answer SET returned=1 WHERE id=1");
  assert.deepEqual(await list(),[]);
  db.run("UPDATE answer SET returned=0 WHERE id=1; UPDATE user SET is_active=0 WHERE id=3");
  assert.deepEqual(await list(),[]);
  db.run("UPDATE user SET is_active=1 WHERE id=3; UPDATE grading_task SET status='superseded'; INSERT INTO course_roster_policy(course_id,manual) VALUES(1,1); INSERT INTO course_listing(course_id,class_id,state) VALUES(3,2,'offline')");
  const reduced=await cards();
  assert.equal(reduced.length,1);
  assert.equal(reduced[0].students,0);
  assert.equal(reduced[0].pending,0);
  db.run('INSERT INTO course_member(course_id,student_id) VALUES(1,3)');
  assert.equal((await cards())[0].pending,1);
});
