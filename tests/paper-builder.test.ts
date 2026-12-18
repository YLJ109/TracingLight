import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {eq} from 'drizzle-orm';
import {randomBytes} from 'node:crypto';
import jwt from 'jsonwebtoken';
import {NextRequest} from 'next/server';
import {GET as questionBank} from '../src/app/api/teacher/exams/question-bank/route';
import {assemblePaper,quantities} from '../src/features/exams/assemble-paper';
import {initDb,getSqlite,closeDb} from '../src/storage/database/db';
import {examEnroll} from '../src/storage/database/shared/schema';
import {saveExamDraft,publishExam} from '../src/services/exam-drafts';

test('draw by type without duplicates and preserve the requested counts',()=>{
  const bank=['single_choice','multiple_choice','multi_choice','judgment','short_answer','code','programming']
    .map((question_type,id)=>({id,question_type}));
  const plan=quantities(bank);
  assert.equal(plan.get('multiple_choice'),2);
  assert.equal(plan.get('programming'),2);
  const drawn=assemblePaper([...bank,bank[0]],plan,()=>0.9);
  assert.equal(new Set(drawn.map(q=>q.id)).size,7);
  assert.deepEqual(quantities(drawn),plan);
  assert.equal(drawn[0].question_type,'single_choice');
  assert.throws(()=>assemblePaper(bank,new Map([['judgment',2]])),/仅有 1/);
  assert.throws(()=>assemblePaper(bank,new Map([['judgment',1.1]])),/非负整数/);
  assert.throws(()=>assemblePaper(bank,new Map([['judgment',101]])),/100/);
});

test('publish uses the current roster while past enrollments stay frozen',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'paper-roster-'));
  const env={...process.env};
  t.after(()=>{closeDb();process.env=env;rmSync(folder,{recursive:true,force:true});});
  process.env.DATABASE_PATH=join(folder,'isolated.db');
  process.env.TRACINGLIGHT_SQLITE_DRIVER='sqljs';
  process.env.JWT_SECRET=randomBytes(32).toString('hex');
  const db=await initDb();
  const sql=getSqlite();
  sql.run(`INSERT INTO school(id,name) VALUES(1,'School');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'College');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'Major');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'A'),(2,1,'B');
    INSERT INTO user(id,username,real_name,role,class_id) VALUES
      (1,'t','T','teacher',NULL),(2,'a','A','student',1),(3,'b','B','student',1),(4,'c','C','student',2);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'A',1,1),(2,'B',1,2);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'Topic');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(1,1,1,'single_choice','medium','Synthetic','A',10);`);
  const list=(id:number)=>db.select().from(examEnroll).where(eq(examEnroll.exam_id,id)).all().map(r=>r.student_id).sort();
  const values={title:'Exam',start_at:'2029-01-01',course_id:1,class_ids:[1,2],question_ids:[1]};
  const first=await saveExamDraft(1,{...values,proctor_config:{require_face:true,allow_camera_skip:true}});
  assert.equal((first.proctor_config as {allow_camera_skip:boolean}).allow_camera_skip,true);
  publishExam(1,first.id);
  assert.deepEqual(list(first.id),[2,3,4]);
  sql.run('INSERT INTO course_roster_policy(course_id,manual) VALUES(1,1); INSERT INTO course_member(course_id,student_id) VALUES(1,2),(1,4)');
  await assert.rejects(()=>saveExamDraft(1,values),/独立选课/);
  const second=await saveExamDraft(1,{...values,class_ids:[1]});
  assert.deepEqual(list(second.id),[2]);
  sql.run('DELETE FROM course_member WHERE course_id=1');
  assert.throws(()=>publishExam(1,second.id),/选课名单/);
  assert.deepEqual(list(second.id),[2]);
  sql.run('INSERT INTO course_member(course_id,student_id) VALUES(1,3)');
  publishExam(1,second.id);
  assert.deepEqual(list(second.id),[3]);
  assert.deepEqual(list(first.id),[2,3,4]);
  assert.throws(()=>publishExam(1,second.id),/草稿/);
  sql.run(`INSERT INTO user(id,username,real_name,role) VALUES(5,'other','other','teacher');
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(3,'foreign',5,1);
    INSERT INTO exam(id,title,course_id,teacher_id,question_ids,start_at)
      VALUES(99,'former teacher',1,5,'[1]','2029-01-01');`);
  const bank=(course:number,userId:number,role:string)=>questionBank(new NextRequest(
    'http://localhost/api/teacher/exams/question-bank?course_id='+course,
    {headers:{Authorization:'Bearer '+jwt.sign({userId,role},process.env.JWT_SECRET!)}}));
  assert.equal((await bank(1,2,'student')).status,403);
  assert.equal((await bank(3,1,'teacher')).status,403);
  const data=await (await bank(1,1,'teacher')).json();
  assert.equal(data.customRoster,true);
  assert.deepEqual(data.templates.map((p:{id:number})=>p.id),[second.id,first.id]);
  assert.deepEqual((await (await bank(2,1,'teacher')).json()).templates,[]);
});
