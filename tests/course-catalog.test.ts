import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {closeDb,initDb} from '../src/storage/database/db';
import {sql} from 'drizzle-orm';
import {courseCatalog} from '../src/services/student-course-catalog';
import {attendanceList,changeAttendance} from '../src/services/attendance';
import {listActivities,runActivity} from '../src/services/classroom';

test('catalog keeps actual zeroes, material progress, enrollment and release boundaries', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'tl-catalog-'));
  const old={...process.env};
  process.env.DATABASE_PATH=join(dir,'catalog.db');
  t.after(()=>{closeDb();process.env=old;rmSync(dir,{recursive:true,force:true});});
  const db=await initDb();
  const run=(s:string)=>db.run(sql.raw(s));
  run("insert into school(id,name) values(1,'S')");
  run("insert into college(id,school_id,name) values(1,1,'C')");
  run("insert into major(id,college_id,name) values(1,1,'M')");
  run("insert into class(id,major_id,name) values(1,1,'A'),(2,1,'B')");
  run("insert into user(id,username,real_name,role,class_id) values(1,'t','T','teacher',null),(2,'a','A','student',1),(3,'b','B','student',1),(4,'c','C','student',2)");
  run("insert into course(id,name,teacher_id,class_id) values(1,'Same',1,1),(2,'Other',1,2),(3,'Filtered',1,1),(4,'Hidden',1,1),(5,'Same',1,1)");
  run("insert into course_listing(course_id,class_id,state) values(4,1,'offline')");
  run('insert into course_roster_policy(course_id,manual) values(3,1)');
  run('insert into course_member(course_id,student_id) values(3,3)');
  run("insert into learning_material(id,course_id,teacher_id,title,type) values(1,1,1,'a','document'),(2,1,1,'b','video')");
  run('insert into learning_behavior_log(student_id,material_id,progress,is_completed) values(2,1,80,0),(3,1,100,1),(3,2,100,1)');
  run("insert into assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time) values(1,1,1,'w','[1]','published','2027-02-01','2027-03-01'),(2,1,1,'d','[1]','draft','2027-01-01','2027-04-01')");
  const list=(day:string,id:number|null=null)=>courseCatalog(2,id,Date.parse(day));
  assert.deepEqual(list('2027-01-10').map(c=>[c.id,c.completed,c.total,c.pending]),[[1,0,2,0],[5,0,0,0]]);
  assert.equal(list('2027-02-11',1)[0].pending,1);
  assert.equal(list('2027-04-11',1)[0].pending,0);
  assert.equal(list('2027-04-11',1)[0].detail?.assignments.length,1);
  assert.deepEqual(list('2027-02-10',3),[]);
  assert.deepEqual(list('2027-02-10',4),[]);
  run('update learning_behavior_log set is_completed=1 where student_id=2 and material_id=1');
  assert.equal(list('2027-02-10')[0].completed,1);
  const teacher={userId:1,role:'teacher' as const,classId:null,username:'t',studentLevel:null};
  const student={...teacher,role:'student' as const,userId:2,username:'a',classId:1};
  changeAttendance(teacher,{action:'start',courseId:1,minutes:5,coded:false});
  runActivity(teacher,{action:'create',courseId:1,title:'Q',kind:'buzz',minutes:5});
  for(const id of [0,1,5]){
    assert.equal(attendanceList(student,id).sessions.length,id===5?0:1);
    assert.equal(listActivities(student,id).activities.length,id===5?0:1);
  }
});
