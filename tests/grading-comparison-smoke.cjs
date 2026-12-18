// Independent demo database. No provider request or access to business answers.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {smoke}=require('./desktop-smoke.cjs');

async function prepare(file){
  const SQL=await require('sql.js')();
  const db=new SQL.Database(fs.readFileSync(file));
  try{
    db.run(`DELETE FROM review_record;
      INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
        VALUES(95241,1,1,'short_answer','easy','Fixture','Fixture',10);
      INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
        VALUES(95241,1,1,'Fixture','[95241]','published','2020-01-01','2099-01-01');
      INSERT INTO answer(id,assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at)
        VALUES(95241,95241,3,95241,'Synthetic',1,'2020-01-02');
      INSERT INTO grading_task(id,assignment_id,answer_id,student_id,question_id,student_answer,knowledge_point_id,question_type,total_score,full_score,status,completed_at)
        VALUES(95241,95241,95241,3,95241,'Synthetic',1,'short_answer',8,10,'completed','2020-01-03');`);
    fs.writeFileSync(file,db.export());
  }finally{db.close();}
}

let stage='login';
smoke(async({browser,baseURL,loginRole})=>{
  const errors=[];
  const teacher=await loginRole(browser,baseURL,'teacher',errors);
  stage='empty';
  await teacher.goto('/teacher/grading-config');
  await teacher.getByText(/在作业批改中确认主观题评分后/).waitFor();
  const exportButton=teacher.getByRole('button',{name:'导出匿名明细'});
  assert.equal(await exportButton.count(),0);
  assert.equal((await teacher.request.get('/api/teacher/grading-config?format=csv')).status(),204);
  const submit=score=>teacher.request.post('/api/teacher/assignments/grade/override',{
    data:{grading_task_id:95241,override_score:score},
  });
  stage='revised score and retry';
  for(const score of [0,9,9])assert.equal((await submit(score)).status(),200);
  await teacher.reload();
  const section=teacher.locator('section').filter({has:teacher.getByText('主观题复核对比',{exact:true})}).last();
  await section.locator('dd').first().waitFor();
  assert.deepEqual(await section.locator('dd').allTextContents(),['1','0','0','1','10.0']);
  stage='anonymous export';
  const [file]=await Promise.all([teacher.waitForEvent('download'),exportButton.click()]);
  assert.equal(file.suggestedFilename(),'grading-comparison.csv');
  const data=fs.readFileSync(await file.path(),'utf8');
  assert.ok(data.startsWith('\uFEFF"课程","题型","满分","建议分","复核分","绝对分差","绝对分差（百分制）"\r\n'));
  assert.equal(data.split('\r\n').length,2);
  assert.ok(data.endsWith(',"简答题","10","8","9","1","10"'));
  assert.doesNotMatch(data,/Synthetic|95241|Fixture/);
  await file.delete();
  stage='responsive layout';
  for(const width of [1366,390,320]){
    await teacher.setViewportSize({width,height:800});
    assert.ok(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  assert.deepEqual(errors,[]);
  console.log('Review comparison, anonymous CSV, final score, repeat save, desktop and mobile widths OK');
},prepare).catch(e=>{
  console.error(stage,e.name,e.stack?.split('\n').find(l=>l.includes('grading-comparison-smoke')));
  process.exitCode=1;
});
