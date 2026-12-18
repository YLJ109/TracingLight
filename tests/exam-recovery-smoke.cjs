// Synthetic paper on a private server, never accesses the user's DB or a model.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {smoke} = require('./desktop-smoke.cjs');

async function prepare(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(file));
  try {
    const ids = db.exec("SELECT id FROM question WHERE course_id=1 AND question_type='single_choice' AND is_active=1 LIMIT 2")[0].values.flat();
    assert.equal(ids.length,2);
    db.run("UPDATE exam SET status='active', start_at=?, end_at=?, duration=12, proctor_config=?, randomized=0, question_ids=?, question_scores=?, has_subjective=0 WHERE id=1",
      [new Date(Date.now()-60000).toISOString(),new Date(Date.now()+3600000).toISOString(),
        JSON.stringify({require_face:false,fullscreen_locked:false,max_switch:20}),
        JSON.stringify(ids), JSON.stringify({[ids[0]]:50,[ids[1]]:50})]);
    fs.writeFileSync(file,db.export());
  } finally { db.close(); }
}

let stage='login';
smoke(async ({browser,baseURL,loginRole})=>{
  const errors=[];
  const p=await loginRole(browser,baseURL,'student',errors);
  p.on('dialog',d=>d.accept());
  const url='/api/student/exams/1';
  const start=await p.request.post(url+'/start',{data:{}});
  assert.equal(start.status(),200);
  await p.goto('/student/exams/1/take');
  const option=p.locator('[id^=exam-q-] button[aria-pressed]').first();
  const button=name=>p.getByRole('button',{name,exact:true}).first();
  const saved=()=>p.getByText(/^已保存 /).first().waitFor();
  await saved();
  await p.getByText(/考试剩余时间不超过 15 分钟/).first().waitFor();
  stage='offline save and reload';
  await p.route('**/exams/1/answer',r=>r.abort());
  await option.click();
  await button('标记').click();
  await button('重试保存').waitFor();
  await p.reload();
  await option.waitFor();
  assert.equal(await option.getAttribute('aria-pressed'),'true');
  await button('取消标记').waitFor();
  await button('重试保存').waitFor();
  stage='encrypted recovery without tab storage';
  const admission=await p.request.get(url+'/take');
  assert.match(admission.headers()['cache-control'],/no-store/);
  const {draft_key:secret}=await admission.json();
  assert.ok(secret && Buffer.from(secret,'base64').length===32);
  const storageState=await p.context().storageState();
  const copies=storageState.origins.flatMap(o=>o.localStorage.filter(v=>v.name.startsWith('tl:exam:')));
  assert.ok(copies.length>0 && copies.every(v=>JSON.parse(v.value).cipher && !v.value.includes('student_answer') && !v.value.includes(secret)));
  const context=await browser.newContext({baseURL,storageState});
  try {
    const recovered=await context.newPage();
    recovered.setDefaultTimeout(12000);
    await recovered.route('**/exams/1/answer',r=>r.abort());
    await recovered.goto('/student/exams/1/take');
    await recovered.getByText(/已恢复本机加密草稿/).first().waitFor();
    await recovered.getByText('本机已加密暂存，联网后重试',{exact:true}).waitFor();
    assert.equal(await recovered.locator('[id^=exam-q-] button[aria-pressed]').first().getAttribute('aria-pressed'),'true');
    await recovered.getByRole('button',{name:'取消标记',exact:true}).waitFor();
  } finally { await context.close(); }
  stage='reconnect';
  await p.unroute('**/exams/1/answer');
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));
  await saved();
  assert.ok(await p.evaluate(()=>!Object.keys(sessionStorage).some(k=>k.startsWith('tl:exam:'))));
  assert.ok(await p.evaluate(()=>!Object.keys(localStorage).some(k=>k.startsWith('tl:exam:'))));
  await p.reload();
  await saved();
  assert.equal(await option.getAttribute('aria-pressed'),'true');
  stage='review first unanswered question';
  await button('交卷').click();
  await button('检查第 2 题（未答）').click();
  await p.locator('[id^=exam-q-]').nth(1).getByText('当前',{exact:true}).waitFor();
  stage='server version wins';
  const state=await (await p.request.get(url+'/take')).json();
  for(const endpoint of ['/answer','/submit']) {
    assert.equal((await p.request.post(url+endpoint,{data:{attempt_id:state.attempt.id+1,revision:state.revision,answers:[]}})).status(),409);
  }
  await p.route('**/exams/1/answer',r=>r.abort());
  const second=p.locator('[id^=exam-q-] button[aria-pressed]').nth(1);
  await second.click();
  await button('重试保存').waitFor();
  // Independently advance the version in the server while the browser is offline.
  const changed=await p.request.post(url+'/answer',{data:{revision:state.revision,
    answers:[{question_id:state.paper[0].id,marked:false}]}});
  assert.equal(changed.status(),200);
  await p.unroute('**/exams/1/answer');
  await p.reload();
  await saved();
  await p.getByText(/答卷版本已变化/).waitFor();
  assert.equal(await option.getAttribute('aria-pressed'),'true');
  assert.equal(await second.getAttribute('aria-pressed'),'false');
  assert.ok(await p.evaluate(()=>!Object.keys(sessionStorage).some(k=>k.startsWith('tl:exam:'))));
  assert.deepEqual(errors,[]);
  console.log('Offline reload, flags, reminders, blank question, revision conflict and cleanup OK');
},prepare).catch(error=>{
  console.error(stage,error.name,error.stack?.split('\n').find(line=>line.includes('exam-recovery-smoke.cjs')));
  process.exitCode=1;
});
