// Use a freshly generated scenario database. The smoke harness copies it to an isolated server.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {smoke} = require('./desktop-smoke.cjs');

const groups = {
  assignments: ['需重做','待提交','未开始','已提交','成绩待发布','已批改','已截止'],
  exams: ['作答中','可进入','未开考','成绩已公布','已交卷','已结束'],
};
let stage = 'seed';

async function check({browser, baseURL, loginRole}) {
  const errors = [];
  const student = await loginRole(browser,baseURL,'student',errors);
  const teacher = await loginRole(browser,baseURL,'teacher',errors);
  for (const [route,labels] of Object.entries(groups)) {
    stage = 'student '+route;
    await student.goto('/student/'+route);
    await student.locator('main ul li').first().waitFor();
    const select = student.getByRole('combobox',{name:'状态'});
    for (const [index,label] of labels.entries()) {
      stage = route+' '+label;
      await student.setViewportSize({width:index%2?1366:390,height:844});
      await select.click();
      const target = student.getByRole('option',{name:new RegExp('^'+label+' [(][1-9]')});
      await target.click();
      const results = student.locator('main ul li');
      await results.first().getByText(label,{exact:true}).first().waitFor();
      assert.ok(await results.count()>0);
      assert.equal(await results.filter({has:student.getByText(label,{exact:true})}).count(),await results.count());
      assert.ok(await student.locator('.page-surface').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    }
  }
  stage='assignment visibility';
  const get=async (page,url)=>{
    const res=await page.request.get('/api/'+url);
    assert.equal(res.status(),200);
    return res.json();
  };
  const {data:work}=await get(student,'student/assignments');
  assert.ok(!work.some(t=>t.id===101 || t.id===201));
  assert.ok(work.every(t=>t.grades_published || t.my_score==null));
  assert.ok(work.some(t=>t.status==='graded' && t.grades_published && t.my_score===100));
  const {exams}=await get(student,'student/exams');
  assert.ok(!exams.some(x=>x.status==='draft'));
  assert.equal(new Set(exams.map(x=>x.state)).size,6);
  stage='optional camera and resume';
  await student.addInitScript(()=>{
    window.cameraRequests=0;
    window.FaceDetector=class {};
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{
      window.cameraRequests++;
      throw new DOMException('Denied','NotAllowedError');
    }}});
  });
  const button=name=>student.getByRole('button',{name,exact:true});
  await student.goto('/student/exams/103');
  await button('跳过摄像头').waitFor();
  assert.equal(await student.evaluate(()=>window.cameraRequests),0);
  assert.ok(await button('进入考试').isDisabled());
  await button('开启摄像头').click();
  await button('重试摄像头').waitFor();
  assert.equal(await student.evaluate(()=>window.cameraRequests),1);
  await button('跳过摄像头').click();
  assert.ok(await button('进入考试').isEnabled());
  assert.equal((await get(student,'student/exams/103')).existing_attempt,null);
  const popup=student.waitForEvent('popup');
  await button('进入考试').click();
  const take=await popup;
  await take.locator('[id^=exam-q-]').first().waitFor({timeout:12000});
  const {attempt}=await get(student,'student/exams/103/take');
  assert.equal(attempt.face_strategy,'skipped');
  assert.equal(attempt.face_verified,false);
  assert.equal((await student.request.post('/api/student/exams/103/face-verify')).status(),409);
  const {rows}=await get(teacher,'teacher/exams/103/monitor');
  assert.equal(rows.find(r=>r.student.id===3)?.attempt?.face_strategy,'skipped');
  await teacher.goto('/teacher/exams/103/monitor');
  await teacher.getByText('已跳过摄像头',{exact:true}).first().waitFor();
  await take.close();
  await student.reload();
  await button('继续作答').waitFor();
  assert.equal(await student.evaluate(()=>window.cameraRequests),0);
  assert.equal((await get(student,'student/exams/103')).existing_attempt.deadline,attempt.deadline);
  stage='unreleased result';
  const hidden=await get(student,'student/exams/106/result');
  assert.equal(hidden.can_view,false);
  assert.ok(!hidden.items?.length);
  const zero=await get(student,'student/exams/110/result');
  assert.equal(zero.can_view,true);
  assert.equal(zero.summary.got_score,0);
  assert.equal(zero.summary.full_score,100);
  stage='published result';
  const released=await get(student,'student/exams/107/result');
  assert.equal(released.can_view,true);
  assert.ok(released.items.length>=50);
  const {appeals}=await get(teacher,'teacher/exams/107/appeals');
  assert.deepEqual(new Set(appeals.map(a=>a.status)),new Set(['pending','resolved','rejected']));
  stage='teacher groups';
  await teacher.goto('/teacher/assignments');
  for (const name of ['待批改','待公布','进行中','未开始','草稿','已结束']) {
    await teacher.getByRole('heading',{name,exact:true}).first().waitFor();
  }
  const papers=await get(teacher,'teacher/exams');
  assert.deepEqual(new Set(papers.exams.map(e=>e.status)),new Set(['draft','scheduled','active','closed']));
  stage='teacher grade queue';
  const admin=await loginRole(browser,baseURL,'admin',errors);
  const {stats}=await get(admin,'admin/grading-queue');
  for(const key of ['pending','processing','completed','failed'])assert.ok(stats[key]>0,key);
  assert.deepEqual(errors,[]);
  await Promise.all([admin.close(),student.close(),teacher.close()]);
  console.log('Student 7 assignment and 6 exam states, teacher groups, release, appeals and grading queue OK');
}

async function main(){
  const root=path.resolve('data/cache');
  fs.mkdirSync(root,{recursive:true});
  const folder=fs.mkdtempSync(path.join(root,'seed-states-'));
  const file=path.join(folder,'scenarios.db');
  try {
    execFileSync(process.execPath,['--import','tsx','src/storage/database/seed.ts','--scenarios','--output',file],{stdio:'pipe'});
    await smoke(check,fs.readFileSync(file));
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(folder);
  }
}

main().catch(e=>{
  console.error(stage,e.name,e.stack?.split('\n').find(s=>s.includes('seed-states-smoke.cjs')));
  process.exitCode=1;
});
