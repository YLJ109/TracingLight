import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import jwt from 'jsonwebtoken';
import {NextRequest} from 'next/server';
import {initDb,getSqlite,closeDb} from '../src/storage/database/db';
import {GET} from '../src/app/api/account/route';

test('student account uses current enrollment and released work, including zero teacher overrides',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'account-scope-'));
  const env={...process.env};
  t.after(()=>{closeDb();process.env=env;rmSync(folder,{recursive:true,force:true});});
  process.env.DATABASE_PATH=join(folder,'isolated.db');
  process.env.TRACINGLIGHT_SQLITE_DRIVER='sqljs';
  process.env.JWT_SECRET=randomBytes(32).toString('hex');
  await initDb();
  const sql=getSqlite();
  sql.run(`INSERT INTO school(id,name) VALUES(1,'School');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'College');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'Major');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'A'),(2,1,'B');
    INSERT INTO user(id,username,real_name,role,class_id) VALUES
      (1,'t','T','teacher',NULL),(2,'a','A','student',1),(3,'b','B','student',1),(4,'c','C','student',2);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'A',1,1),(2,'B',1,2);
    INSERT INTO user(id,username,real_name,role) VALUES(5,'u','U','teacher');
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(3,'Excluded',5,1),(4,'Other',1,1);
    INSERT INTO course_roster_policy(course_id,manual) VALUES(3,1);
    INSERT INTO course_member(course_id,student_id) VALUES(3,3);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'First'),(3,3,'Second'),(4,4,'Third');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(1,1,1,'single_choice','medium','Synthetic','A',10);
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,start_time,end_time)
      SELECT id,id,teacher_id,name,'[1]','2025-01-01','2026-01-01' FROM course;
    INSERT INTO answer(assignment_id,student_id,question_id,is_submitted) VALUES(1,2,1,1);
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(2,1,1,'single_choice','medium','Second','A',10),
        (3,3,3,'single_choice','medium','Third','A',10),(4,4,4,'single_choice','medium','Fourth','A',10);
    UPDATE assignment SET grades_published=1 WHERE id IN (1,3);
    INSERT INTO answer(assignment_id,student_id,question_id,is_submitted) VALUES(1,2,2,1),(3,2,3,1),(4,2,4,1);
    INSERT INTO grading_task(assignment_id,student_id,answer_id,question_id,knowledge_point_id,full_score,total_score,teacher_override_score,question_type,status)
      SELECT assignment_id,student_id,id,question_id,assignment_id,10,8,CASE WHEN question_id=1 THEN 0 END,'single_choice','completed' FROM answer;
    INSERT INTO error_book(student_id,knowledge_point_id,assignment_id,review_status)
      VALUES(2,1,1,'mastered'),(2,3,3,'pending'),(2,4,4,'pending');`);
  const read=(userId:number,role:string)=>GET(new NextRequest('http://localhost/api/account',
    {headers:{Authorization:'Bearer '+jwt.sign({userId,role},process.env.JWT_SECRET!)}})).then(r=>r.json()).then(r=>r.data);
  assert.equal((await GET(new NextRequest('http://localhost/api/account'))).status,401);
  assert.equal((await read(1,'teacher')).stats,null);
  const current=await read(2,'student');
  assert.deepEqual(current.advisor.map((a:{id:number})=>a.id),[1]);
  assert.deepEqual(current.stats,{completedAssignments:1,totalErrors:1,masteredErrors:1,avgScore:40});
  sql.run('INSERT INTO course_roster_policy(course_id,manual) VALUES(1,1),(4,1)');
  const withdrawn=await read(2,'student');
  assert.deepEqual(withdrawn.advisor,[]);
  assert.deepEqual(withdrawn.stats,{completedAssignments:0,totalErrors:0,masteredErrors:0,avgScore:0});
});
