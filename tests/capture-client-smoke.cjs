// Only canvas.captureStream() is used. No display picker or live device input.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {smoke} = require('./desktop-smoke.cjs');

async function prepare(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(file));
  try {
    db.run("UPDATE exam SET status='active', start_at=?, end_at=?, proctor_config=? WHERE id=1",[
      new Date(Date.now()-60000).toISOString(),new Date(Date.now()+3600000).toISOString(),
      JSON.stringify({capture_enabled:true,require_face:false,fullscreen_locked:false,max_switch:20}),
    ]);
    fs.writeFileSync(file,db.export());
  } finally { db.close(); }
}

let stage='login';
smoke(async({browser,baseURL,loginRole})=>{
  const errors=[];
  const page=await loginRole(browser,baseURL,'student',errors);
  const url='/api/student/exams/1';
  const start=await page.request.post(url+'/start',{data:{}});
  assert.equal(start.status(),200);
  const {attempt}=await start.json();
  await page.addInitScript(()=>{
    let settings;
    window.captureTest={mode:'deny',calls:0};
    const test=window.captureTest;
    Object.defineProperties(navigator.mediaDevices,{
      setCaptureHandleConfig:{value:config=>{settings=config;}},
      getDisplayMedia:{value:async options=>{
        test.calls++;
        if(test.mode==='deny')throw new DOMException('Denied','NotAllowedError');
        if(options.audio!==false || settings.permittedOrigins.join()!==location.origin)throw Error('privacy');
        const canvas=document.createElement('canvas');
        canvas.width=640;
        canvas.height=360;
        const stream=canvas.captureStream(5);
        test.track=stream.getVideoTracks()[0];
        test.track.getSettings=()=>({displaySurface:test.mode==='desktop'?'monitor':'browser'});
        test.track.getCaptureHandle=()=>({origin:location.origin,handle:test.mode==='other'?'other':settings.handle});
        canvas.getContext('2d').fillRect(0,0,640,360);
        test.canvas=canvas;
        return stream;
      }},
    });
    const interval=window.setInterval.bind(window);
    window.setInterval=(fn,ms,...args)=>{
      if(ms===60000 && test.track?.readyState==='live') test.tick=fn;
      return interval(fn,ms,...args);
    };
  });
  const uploads=[];
  await page.route('**/exams/1/captures',route=>{
    const r=route.request();
    uploads.push({attempt:r.headers()['x-attempt-id'],mime:r.headers()['content-type'],size:r.postDataBuffer().length});
    return route.continue();
  });
  await page.goto('/student/exams/1/take');
  const bar=page.getByRole('region',{name:'监考截图'});
  const click=name=>bar.getByRole('button',{name,exact:true}).click();
  stage='authorization';
  await bar.waitFor();
  assert.equal(await page.evaluate(()=>window.captureTest.calls),0);
  await click('授权共享');
  await bar.getByText('未授权，可继续答题').waitFor();
  for(const mode of ['desktop','other']) {
    stage=mode;
    await page.evaluate(m=>{window.captureTest.mode=m;},mode);
    await click('授权共享');
    await bar.getByText('仅可共享当前考试标签页，请重新选择').waitFor();
    assert.equal(await page.evaluate(()=>window.captureTest.track.readyState),'ended');
  }
  stage='verified capture';
  await page.evaluate(()=>{window.captureTest.mode='self';});
  await click('授权共享');
  await bar.getByText('正在共享').waitFor();
  assert.equal(uploads.length,0);
  await page.evaluate(()=>window.captureTest.tick());
  assert.equal(uploads.length,1);
  assert.equal(uploads[0].attempt,String(attempt.id));
  assert.equal(uploads[0].mime,'image/jpeg');
  assert.ok(uploads[0].size>0 && uploads[0].size<=400*1024);
  stage='stop';
  await click('停止共享');
  await page.evaluate(()=>window.captureTest.tick());
  assert.equal(await page.evaluate(()=>window.captureTest.track.readyState),'ended');
  assert.equal(uploads.length,1);
  stage='source changed';
  await click('授权共享');
  await bar.getByText('正在共享').waitFor();
  await page.evaluate(()=>{
    window.captureTest.mode='other';
    window.captureTest.track.dispatchEvent(new Event('capturehandlechange'));
  });
  await bar.getByText('仅可共享当前考试标签页，请重新选择').waitFor();
  assert.equal(await page.evaluate(()=>window.captureTest.track.readyState),'ended');
  assert.equal(uploads.length,1);
  stage='teacher capture history';
  const teacher=await loginRole(browser,baseURL,'teacher',errors);
  await teacher.goto('/teacher/exams/1/monitor');
  await teacher.getByRole('button',{name:/查看.*的考试截图/}).first().click();
  const preview=teacher.getByRole('img',{name:'考试标签页截图'});
  await preview.waitFor();
  await preview.evaluate(el=>el.decode());
  assert.ok(await preview.evaluate(el=>el.naturalWidth>0));
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Simulated share authorization, source validation, minute tick and stop OK');
},prepare).catch(e=>{
  console.error(stage,e.name,e.stack?.split('\n').find(l=>l.includes('capture-client-smoke')));
  process.exitCode=1;
});
