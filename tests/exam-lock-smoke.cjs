// Private test paper, synthetic accounts. No screen share or webcam.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {smoke}=require('./desktop-smoke.cjs');
async function prepare(file){
  const SQL=await require('sql.js')();
  const db=new SQL.Database(fs.readFileSync(file));
  try{
    db.run("UPDATE exam SET status='active',start_at=?,end_at=?,proctor_config=? WHERE id=1",[
      new Date(Date.now()-60000).toISOString(),new Date(Date.now()+3600000).toISOString(),
      JSON.stringify({require_face:false,fullscreen_locked:true,max_switch:3,max_fullscreen_exits:3,
        disable_devtools:true,disable_copy:true,disable_paste:true}),
    ]);
    fs.writeFileSync(file,db.export());
  }finally{db.close();}
}
let stage='login';
smoke(async({browser,baseURL,loginRole})=>{
  const errors=[];
  const page=await loginRole(browser,baseURL,'student',errors);
  const endpoint='/api/student/exams/1';
  assert.equal((await page.request.post(endpoint+'/start',{data:{}})).status(),200);
  const button=name=>page.getByRole('button',{name,exact:true});
  stage='CSP and fullscreen entry';
  const response=await page.goto('/student/exams/1/take');
  assert.match(response.headers()['content-security-policy'],/script-src 'nonce-/);
  await button('点击开始全屏考试').waitFor();
  // F11 changes display-mode but does not create a DOM fullscreen element.
  await page.addInitScript(()=>{
    if (!sessionStorage.getItem('test-fullscreen')) return;
    const original=window.matchMedia.bind(window);
    const mode=original('(display-mode: fullscreen)');
    Object.defineProperty(mode,'matches',{value:true,configurable:true});
    window.matchMedia=query=>query===mode.media ? mode : original(query);
  });
  await page.evaluate(()=>sessionStorage.setItem('test-fullscreen','1'));
  await page.reload();
  await page.getByText('防作弊锁定 · 禁止退出全屏',{exact:true}).waitFor();
  assert.equal(await button('点击开始全屏考试').count(),0);
  assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
  // Restore the browser's native media query for the exit/re-entry checks.
  await page.evaluate(()=>sessionStorage.removeItem('test-fullscreen'));
  await page.reload();
  stage='DOM fullscreen acknowledged in a smaller browser window';
  await button('点击开始全屏考试').waitFor();
  await page.evaluate(()=>{
    Object.defineProperty(window,'outerWidth',{configurable:true,value:screen.width-240});
    Object.defineProperty(window,'outerHeight',{configurable:true,value:screen.height-160});
  });
  await button('点击开始全屏考试').click();
  await page.waitForFunction(()=>!!document.fullscreenElement);
  await page.evaluate(()=>window.dispatchEvent(new Event('resize')));
  await button('点击开始全屏考试').waitFor();
  assert.ok(await page.locator('[id^=exam-q-]').first().evaluate(el=>!!el.closest('[inert]')));
  await page.evaluate(()=>{
    Object.defineProperty(window,'outerWidth',{configurable:true,value:screen.width});
    Object.defineProperty(window,'outerHeight',{configurable:true,value:screen.height});
    window.dispatchEvent(new Event('resize'));
  });
  await button('点击开始全屏考试').waitFor({state:'hidden'});
  stage='clipboard and hotkeys';
  const blocked=await page.evaluate(()=>{
    const events=['copy','cut','paste','drop','contextmenu'].map(type=>new Event(type,{bubbles:true,cancelable:true}));
    events.push(new KeyboardEvent('keydown',{key:'F12',cancelable:true,bubbles:true}));
    return events.every(e=>!document.body.dispatchEvent(e));
  });
  assert.ok(blocked);
  const option=page.locator('[id^=exam-q-] button[aria-pressed]').first();
  await option.click();
  let finalAnswer;
  for(let n=1;n<=4;n++){
    stage='fullscreen exit '+n;
    if (n===4) {
      // The proctor request must carry the unsaved edit when the draft endpoint is down.
      await page.route('**/exams/1/answer',route=>route.abort());
      const other=page.locator('[id^=exam-q-] button[aria-pressed=false]').first();
      await other.click();
      await button('重试保存').waitFor();
    }
    const ack=page.waitForResponse(r=>r.url().endsWith('/proctor') && r.request().postDataJSON()?.events?.[0].type==='fullscreen_exit');
    if(n===1 || n===4) await page.keyboard.press('F11');
    else if(n===3) {
      // A failed manual submit cannot leave the paper unlocked outside fullscreen.
      await page.route('**/exams/1/submit',async route=>{
        await page.evaluate(()=>document.exitFullscreen());
        await route.abort();
      },{times:1});
      await button('交卷').click();
      await button('确认交卷').click();
    } else await page.evaluate(()=>document.exitFullscreen());
    const response=await ack;
    const body=response.request().postDataJSON();
    const reported=await response.json();
    if(n===4) {
      assert.ok(Number.isSafeInteger(body.revision));
      finalAnswer=body.answers.find(item=>item.student_answer);
      assert.ok(finalAnswer);
      assert.equal(reported.used_saved_answers,false);
      assert.equal(reported.auto_submitted,true);
      assert.equal(reported.reason,'fullscreen_overflow');
      break;
    }
    assert.equal(body.answers,undefined);
    await page.getByText('试卷已锁定',{exact:true}).waitFor();
    assert.equal(reported.fullscreen_exit_count,n);
    assert.ok(await option.evaluate(el=>!!el.closest('[inert]')));
    await page.evaluate(()=>document.dispatchEvent(new Event('fullscreenchange')));
    if(n===2){
      await page.reload();
      await page.getByText('试卷已锁定',{exact:true}).waitFor();
    }
    await button('返回全屏继续答题').click();
    await page.waitForFunction(()=>!!document.fullscreenElement);
  }
  await page.getByText('提交成功',{exact:true}).waitFor();
  const result=await (await page.request.get(endpoint+'/result')).json();
  assert.equal(result.can_view,false);
  const teacher=await loginRole(browser,baseURL,'teacher',errors);
  const monitor=await (await teacher.request.get('/api/teacher/exams/1/monitor')).json();
  const row=monitor.rows.find(r=>r.student.id===3);
  assert.equal(row.attempt.status,'auto_submitted');
  assert.equal(row.attempt.fullscreen_exit_count,4);
  assert.equal(row.events.filter(e=>e.type==='fullscreen_exit').length,4);
  const details=await (await teacher.request.get('/api/teacher/exams/1/students/3')).json();
  const saved=details.data.details.find(item=>item.question.id===finalAnswer.question_id);
  assert.ok(saved?.answer?.student_answer===finalAnswer.student_answer);
  stage='teacher control';
  await teacher.goto('/teacher/exams/new');
  await teacher.locator('#exit-limit').click();
  await teacher.getByRole('option',{name:/仅锁定/}).click();
  assert.match(await teacher.locator('#exit-limit').innerText(),/仅锁定/);
  assert.equal(await teacher.locator('#captures').getAttribute('aria-checked'),'false');
  assert.deepEqual(errors,[]);
  console.log('CSP, clipboard, F11, exit, resume and fourth exit autosubmit OK');
},prepare).catch(e=>{
  console.error(stage,e.name,e.stack?.split('\n').find(l=>l.includes('exam-lock-smoke.cjs')));
  process.exitCode=1;
});
