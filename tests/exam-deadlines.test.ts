import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getSqlite, initDb } from '../src/storage/database/db';
import { createExamDeadlineWorker } from '../src/modules/jobs/exam-deadlines';

async function setup(t:TestContext) {
  const root = mkdtempSync(join(tmpdir(),'tl-deadlines-'));
  const prior = {...process.env};
  Object.assign(process.env,{DATABASE_PATH:join(root,'synthetic.db'),TRACINGLIGHT_SQLITE_DRIVER:'sqljs'});
  t.after(()=>{
    closeDb();
    process.env = prior;
    rmSync(root,{recursive:true,force:true});
  });
  await initDb();
  getSqlite().run(`
    INSERT INTO school(id,name) VALUES (1,'School');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'College');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'Major');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'A'),(2,1,'B');
    INSERT INTO user(id,username,real_name,role,class_id,is_active) VALUES
      (1,'t1','T','teacher',NULL,1),(3,'s1','S','student',1,1),(4,'s2','S2','student',2,1);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'Course',1,1);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'Topic');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(1,1,1,'single_choice','medium','Q1','A',3),(2,1,1,'short_answer','medium','Q2','X',6);
  `);
}

function add(id:number, event='entry') {
  getSqlite().run(`
    INSERT INTO exam(id,course_id,teacher_id,title,status,start_at,question_ids)
      VALUES(${id},1,1,'Exam','active','2020-01-01','[1,2]');
    INSERT INTO exam_enroll(id,exam_id,student_id,class_id) VALUES(${id},${id},3,1);
    INSERT INTO exam_attempt(id,exam_id,enroll_id,student_id,started_at,deadline)
      VALUES(${id},${id},${id},3,'2020-01-02T09:00:00.000Z','2020-01-02T10:00:00.000Z');
    INSERT INTO exam_answer(attempt_id,exam_id,student_id,question_id,student_answer,saved_at)
      VALUES(${id},${id},3,1,'B','2020-01-02T09:55:00.000Z');
  `);
  if(event) getSqlite().run("INSERT INTO exam_proctor_event(exam_id,attempt_id,student_id,type,created_at) VALUES(?,?,3,?,'2020-01-02T09:01:00.000Z')",[id,id,event]);
}

function rows(sql:string) {
  return getSqlite().exec(sql)[0]?.values ?? [];
}

test('restart catches active sessions once using only saved answers and skips four legacy attempts',async t=>{
  await setup(t);
  for (let i=1;i<=4;i++) add(i,i===1?'heartbeat':'');
  add(5); add(6,'reentry'); add(7,'session_heartbeat');
  closeDb();
  await initDb();
  const sweep=createExamDeadlineWorker();
  await Promise.all([sweep(),sweep()]);
  await createExamDeadlineWorker()();
  assert.deepEqual(rows("SELECT id FROM exam_attempt WHERE status='in_progress' ORDER BY id"),[[1],[2],[3],[4]]);
  assert.deepEqual(rows("SELECT status,submitted_via,count(*) FROM exam_attempt WHERE id>4 GROUP BY 1,2"),
    [['auto_submitted','exceed',3]]);
  assert.deepEqual(rows('SELECT question_id,student_answer,status,total_score,count(*) FROM exam_grading GROUP BY 1,2,3,4 ORDER BY 1'),
    [[1,'B','queued',null,3],[2,'','completed',0,3]]);
  assert.deepEqual(rows('PRAGMA foreign_key_check'),[]);
});

test('wrong roster, revoked, early, disabled or handled attempts are never finalized',async t=>{
  await setup(t);
  for (let i=1;i<=13;i++) add(i);
  getSqlite().run(`
    UPDATE exam SET status='closed' WHERE id=1;
    UPDATE exam SET grades_published=1 WHERE id=2;
    UPDATE exam SET auto_submit=0 WHERE id=3;
    UPDATE exam SET status='draft' WHERE id=4;
    UPDATE exam_attempt SET status='terminated' WHERE id=5;
    UPDATE exam_attempt SET deadline='2099-01-01T00:00:00.000Z' WHERE id=6;
    UPDATE exam_enroll SET allow=0 WHERE id=7;
    UPDATE exam_enroll SET enroll_status='absent' WHERE id=8;
    UPDATE exam_enroll SET student_id=4 WHERE id=9;
    UPDATE exam_proctor_event SET student_id=4 WHERE exam_id=10;
    UPDATE exam_proctor_event SET created_at='2021-01-01' WHERE exam_id=11;
    UPDATE exam_answer SET student_id=4 WHERE exam_id=12;
    UPDATE exam_enroll SET class_id=2 WHERE id=13;
  `);
  await createExamDeadlineWorker()();
  assert.deepEqual(rows('SELECT count(*) FROM exam_grading'),[[0]]);
  assert.deepEqual(rows("SELECT count(*) FROM exam_attempt WHERE status='in_progress'"),[[12]]);
});

test('deadline extensions and revocations between selection and commit win, failed papers retry',async t=>{
  await setup(t);
  for(let i=1;i<=4;i++) add(i);
  getSqlite().run("UPDATE exam SET question_ids='[2,999]' WHERE id=4");
  const sweep=createExamDeadlineWorker();
  const pending=sweep();
  // The first transaction has committed, subsequent candidates still need their own guards.
  getSqlite().run("UPDATE exam_attempt SET deadline='2099-01-01T00:00:00.000Z' WHERE id=2; UPDATE exam_enroll SET allow=0 WHERE id=3");
  await pending;
  assert.deepEqual(rows("SELECT id FROM exam_attempt WHERE status='auto_submitted'"),[[1]]);
  getSqlite().run("UPDATE exam SET question_ids='[1,2]' WHERE id=4");
  await sweep();
  assert.deepEqual(rows("SELECT id FROM exam_attempt WHERE status='auto_submitted' ORDER BY id"),[[1],[4]]);
  assert.deepEqual(rows('SELECT count(*) FROM exam_grading'),[[4]]);
});
