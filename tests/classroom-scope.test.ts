import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {eq} from 'drizzle-orm';
import {randomBytes} from 'node:crypto';
import jwt from 'jsonwebtoken';
import {NextRequest} from 'next/server';
import {GET as participation} from '../src/app/api/teacher/students/[id]/participation/route';
import {initDb,getSqlite,closeDb} from '../src/storage/database/db';
import {attendanceList,changeAttendance} from '../src/services/attendance';
import {listActivities,runActivity,getGroupFile} from '../src/services/classroom';
import {classroomParticipant} from '../src/storage/database/shared/schema';

test('attendance, classroom and participation follow enrollment changes',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'classroom-scope-'));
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
    INSERT INTO user(id,username,real_name,role) VALUES(5,'u','U','teacher');
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(3,'Excluded',1,1),(4,'Other',5,1);
    INSERT INTO course_roster_policy(course_id,manual) VALUES(3,1);
    INSERT INTO course_member(course_id,student_id) VALUES(3,3);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'First'),(3,3,'Second'),(4,4,'Third');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(1,1,1,'single_choice','medium','Synthetic','A',10);
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,start_time,end_time)
      SELECT id,id,teacher_id,name,'[1]','2025-01-01','2026-01-01' FROM course;
    INSERT INTO answer(assignment_id,student_id,question_id,is_submitted) VALUES(1,2,1,1);
    INSERT INTO learning_material(id,course_id,teacher_id,title,type) SELECT id,id,teacher_id,name,'document' FROM course;
    INSERT INTO learning_behavior_log(student_id,material_id,watch_duration) SELECT 2,id,3600 FROM course;
    INSERT INTO discussion_post(id,course_id,author_id,title,content) SELECT id,id,2,name,'Post' FROM course;
    INSERT INTO discussion_reply(post_id,author_id,content) SELECT id,2,'Reply' FROM discussion_post;
    INSERT INTO error_book(student_id,knowledge_point_id,review_status) VALUES(2,1,'mastered'),(2,3,'pending'),(2,4,'pending');`);
  const teacher={userId:1,role:'teacher' as const,classId:null,username:'t',studentLevel:null};
  const first={...teacher,userId:2,role:'student' as const,classId:1,username:'a'};
  const second={...first,userId:3,username:'b'};
  const score=(student:number)=>participation(new NextRequest('http://localhost/api/teacher/students/'+student+'/participation',
    {headers:{Authorization:'Bearer '+jwt.sign({userId:1,role:'teacher'},process.env.JWT_SECRET!)}}),
    {params:Promise.resolve({id:String(student)})});
  await t.test('only current shared courses count for each component',async()=>{
    const res=await score(2);
    assert.equal(res.status,200);
    const {assignedCount,submittedCount,homeworkRate,readingMinutes,postCount,replyCount,reviewRate}= (await res.json()).data;
    assert.deepEqual([assignedCount,submittedCount,homeworkRate,readingMinutes,postCount,replyCount,reviewRate],[1,1,100,60,1,1,100]);
  });
  const {id:sessionId}=changeAttendance(teacher,{action:'start',courseId:1,minutes:10,coded:false});
  const {id}=runActivity(teacher,{action:'create',kind:'group',teams:2,title:'Group',courseId:1,minutes:10});
  // Keep the group deterministic for the removal and delegated response test.
  db.update(classroomParticipant).set({team:1}).where(eq(classroomParticipant.activityId,id)).run();
  assert.equal(listActivities(teacher,1).activities[0].members.length,2);
  sql.run('INSERT INTO course_roster_policy(course_id,manual) VALUES(1,1); INSERT INTO course_member(course_id,student_id) VALUES(1,2),(1,4)');
  await t.test('roster intersects the original lists and the current class',()=>{
    assert.equal(attendanceList(second,1).sessions.length,0);
    assert.throws(()=>changeAttendance(second,{action:'sign',sessionId}));
    assert.equal(listActivities(second,1).activities.length,0);
    assert.throws(()=>runActivity(second,{action:'respond',id,value:'test'}));
    const session=attendanceList(teacher,1).sessions[0];
    assert.ok('members' in session);
    assert.deepEqual(session.members.map(s=>s.id),[2]);
    assert.deepEqual(listActivities(teacher,1).activities[0].members.map(s=>s.studentId),[2]);
    assert.equal(listActivities(first,1).activities[0].members.length,1);
  });
  changeAttendance(first,{action:'sign',sessionId});
  changeAttendance(teacher,{action:'end',sessionId});
  await t.test('teachers cannot correct a withdrawn student',()=>{
    assert.throws(()=>changeAttendance(teacher,{action:'correct',studentId:3,sessionId,revision:0,status:'present'}));
    changeAttendance(teacher,{action:'correct',studentId:2,sessionId,revision:0,status:'leave'});
  });
  runActivity(first,{action:'respond',id,value:'test',file:{filename:'test.txt',payload:'YQ=='}});
  await t.test('group responses do not write to withdrawn accounts',()=>{
    assert.throws(()=>getGroupFile(second,id,1));
    assert.equal(getGroupFile(first,id,1).filename,'test.txt');
    assert.equal(db.select().from(classroomParticipant).where(eq(classroomParticipant.studentId,3)).get()?.response,null);
  });
  sql.run('DELETE FROM course_member WHERE course_id=1');
  await t.test('past participants cannot receive new rewards after withdrawal',()=>{
    assert.throws(()=>runActivity(teacher,{action:'award',id,studentId:2,amount:1}));
  });
  await t.test('losing the final shared course prevents teacher access',async()=>{
    assert.equal((await score(2)).status,403);
    assert.equal((await score(3)).status,200);
  });
});
