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

import { GET as detail } from '../src/app/api/teacher/students/[id]/route';
import { GET as participation } from '../src/app/api/teacher/students/[id]/participation/route';
import { GET as peers } from '../src/app/api/teacher/assignments/[id]/peer-review/route';
import { GET as received, POST as submitReview } from '../src/app/api/student/peer-review/route';

test('roster analytics scope follows individual courses across withdrawals and re-enrollment', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'tl-roster-stats-'));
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
      (1,'t1','T1','teacher',NULL),(2,'t2','T2','teacher',NULL),
      (3,'s3','S3','student',1),(4,'s4','S4','student',1),(5,'s5','S5','student',1),(6,'s6','S6','student',2);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'A',1,1),(2,'B',1,1),(3,'C',2,1);
    INSERT INTO course_roster_policy(course_id,manual) VALUES(1,1),(2,1);
    INSERT INTO course_member(course_id,student_id) VALUES(1,3),(1,4),(1,6),(2,4);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'A'),(2,2,'B'),(3,3,'C');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      SELECT id,id,id,'short_answer','medium',name,'synthetic',10 FROM course;
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
      SELECT id,id,teacher_id,name,'['||id||']','published','2020-01-01','2021-01-01' FROM course;
    INSERT INTO answer(id,assignment_id,student_id,question_id,is_submitted) VALUES
      (1,1,3,1,1),(2,2,3,2,1),(3,3,3,3,1),(4,1,4,1,1),(5,1,5,1,1),(6,1,6,1,1);
    INSERT INTO grading_task(assignment_id,student_id,answer_id,question_id,knowledge_point_id,full_score,total_score,question_type,status)
      SELECT assignment_id,student_id,id,question_id,question_id,10,CASE WHEN id=1 THEN 8 ELSE 1 END,'short_answer','completed'
      FROM answer WHERE id<>4;
    INSERT INTO error_book(student_id,knowledge_point_id,assignment_id) VALUES(3,1,1),(3,2,2),(3,3,3);
    INSERT INTO knowledge_mastery_log(student_id,knowledge_point_id,mastery_rate) VALUES(3,1,80),(3,2,20),(3,3,10);
    INSERT INTO learning_material(id,course_id,teacher_id,title,type) SELECT id,id,teacher_id,name,'video' FROM course;
    INSERT INTO learning_behavior_log(student_id,material_id,watch_duration) VALUES(3,1,120),(3,2,60),(3,3,60);
    INSERT INTO discussion_post(id,course_id,author_id,title,content) SELECT id,id,3,name,'test' FROM course;
    INSERT INTO discussion_reply(post_id,author_id,content) SELECT id,3,'test' FROM course;
    INSERT INTO peer_review(assignment_id,question_id,reviewer_id,reviewee_id,total_score)
      VALUES(1,1,4,3,8),(1,1,5,3,6),(1,1,3,5,1);`);
  const req = (id=1,query='') => new NextRequest('http://localhost/api?'+query,{
    headers:{Authorization:'Bearer '+jwt.sign({userId:id,role:id>2?'student':'teacher',token_version:0},secret)},
  });
  const params = (id:number) => ({params:Promise.resolve({id:String(id)})});
  const stats = async(query='') => (await (await GET(req(1,query))).json()).data;
  for (const query of ['', 'class_id=1']) {
    const data = await stats(query);
    assert.equal(data.totalStudents,2);
    assert.deepEqual(data.assignmentCompletion.map((r:{submittedCount:number,totalStudents:number}) =>
      [r.submittedCount,r.totalStudents]),[[2,2],[0,1]]);
    assert.deepEqual(data.students.map((r:{radarData:{completionRate:number}})=>r.radarData.completionRate),[100,50]);
    assert.equal(data.overview.avgScore,80);
    assert.equal(data.overview.avgMasteryRate,80);
    assert.equal(data.overview.totalErrors,1);
    assert.equal(data.readingStats.totalReadonlySeconds,120);
  }
  assert.equal((await stats('course_id=2')).totalStudents,1);
  assert.equal((await stats('course_id=2')).overview.avgScore,null);
  const profile = (await (await detail(req(),params(3))).json()).data;
  assert.equal(profile.gradings.length,1);
  assert.equal(profile.errors.length,1);
  assert.equal(profile.knowledgeMastery.length,1);
  const score = (await (await participation(req(),params(3))).json()).data;
  assert.deepEqual([score.submittedCount,score.assignedCount,score.readingMinutes,score.postCount,score.replyCount],[1,1,2,1,1]);
  const peerData = (await (await peers(req(),params(1))).json()).data;
  assert.deepEqual(peerData.submissions,{submitted:2,total:2});
  assert.equal(peerData.reviews.length,1);
  assert.equal(peerData.peerScores[0].review_count,1);
  assert.equal((await (await received(req(3,'assignment_id=1&mine=1'))).json()).data.length,1);
  assert.equal((await peers(req(2),params(1))).status,403);
  db.run(`UPDATE assignment SET peer_review='{"enabled":true}' WHERE id=1`);
  const submit = (reviewer:number,reviewee:number,question=1) => submitReview(new NextRequest('http://localhost/api',{
    method:'POST',headers:req(reviewer).headers,
    body:JSON.stringify({assignment_id:1,question_id:question,reviewee_id:reviewee,total_score:7}),
  }));
  assert.equal((await submit(4,3)).status,200);
  assert.equal((await submit(4,3,2)).status,400);
  assert.equal((await submit(4,5)).status,403);
  assert.equal((await submit(5,4)).status,403);
  db.run('UPDATE answer SET returned=1 WHERE id=4');
  assert.equal((await submit(4,3)).status,403);
  assert.equal((await submit(3,4)).status,400);
  assert.equal((await stats('course_id=1')).assignmentCompletion[0].submittedCount,1);
  assert.equal((await (await participation(req(),params(4))).json()).data.submittedCount,0);
  assert.equal((await (await peers(req(),params(1))).json()).data.submissions.submitted,1);
  db.run('UPDATE answer SET returned=0 WHERE id=4; UPDATE user SET is_active=0 WHERE id=4');
  assert.equal((await stats()).totalStudents,1);
  assert.equal((await detail(req(),params(4))).status,403);
  assert.equal((await (await peers(req(),params(1))).json()).data.reviews.length,0);
  db.run('UPDATE user SET is_active=1 WHERE id=4');
  db.run('DELETE FROM course_member WHERE course_id=1');
  assert.equal((await submit(4,3)).status,403);
  for(const id of [3,5,6]) {
    assert.equal((await detail(req(),params(id))).status,403);
    assert.equal((await participation(req(),params(id))).status,403);
  }
  assert.equal((await stats('course_id=1')).totalStudents,0);
  assert.equal((await stats()).totalStudents,1);
  assert.equal((await stats()).overview.avgScore,null);
  db.run('UPDATE course_roster_policy SET manual=0 WHERE course_id=1');
  assert.equal((await stats('course_id=1')).totalStudents,3);
  assert.equal((await stats()).overview.avgScore,45);
});
