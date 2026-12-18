// Production router, isolated database and teacher-owned templates only.
const assert=require('node:assert/strict');
const path=require('node:path');
const {smoke}=require('./desktop-smoke.cjs');
let stage='login';
smoke(async ({browser,baseURL,loginRole})=>{
  const errors=[];
  const page=await loginRole(browser,baseURL,'teacher',errors);
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  const open=async()=>{
    await page.goto('/teacher/exams/new');
    await page.locator('[id^=bank-]').first().waitFor();
    await button('随机组卷').click();
  };
  const dialog=page.getByRole('dialog');
  stage='draw';
  await open();
  for(const [width,height] of [[1366,768],[390,844],[320,640]]){
    await page.setViewportSize({width,height});
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const action=await button('按题型抽取').boundingBox();
    assert.ok(action.y+action.height<=height);
    if(process.env.TL_SCREENSHOTS)await page.screenshot({
      path:path.join(process.env.TL_SCREENSHOTS,'paper-builder-'+width+'.png'),animations:'disabled',
    });
  }
  const count=page.getByLabel('单选题数量');
  await count.fill('100');
  await button('按题型抽取').click();
  await dialog.getByRole('alert').waitFor();
  await count.fill('2');
  await button('按题型抽取').click();
  await dialog.waitFor({state:'detached'});
  await page.getByText('试卷预览 · 已选 2 题',{exact:true}).waitFor();
  stage='save and reuse';
  await page.setViewportSize({width:1366,height:768});
  await page.getByPlaceholder(/例如.*Python/).fill('阶段测验模板');
  await page.getByLabel('考试时间').fill('2030-01-01T12:00');
  const created=page.waitForResponse(r=>r.url().endsWith('/api/teacher/exams')&&r.request().method()==='POST');
  await button('创建考试草稿').click();
  const response=await created;
  assert.equal(response.status(),200);
  const id=(await response.json()).id;
  await page.waitForURL('**/teacher/exams/'+id);
  const source=await (await page.request.get('/api/teacher/exams/'+id)).json();
  assert.equal(new Set(source.exam.question_ids).size,2);
  await open();
  await page.getByLabel('试卷模板',{exact:true}).selectOption(String(id));
  assert.equal(await count.inputValue(),'2');
  await button('复用原题').click();
  await dialog.waitFor({state:'detached'});
  for(const q of source.exam.question_ids)assert.ok(await page.locator('#bank-'+q).isChecked());
  await button('随机组卷').click();
  await page.getByLabel('试卷模板',{exact:true}).selectOption(String(id));
  await count.fill('1');
  await button('按题型抽取').click();
  await page.getByText('试卷预览 · 已选 1 题',{exact:true}).waitFor();
  assert.equal((await (await page.request.get('/api/teacher/exams/'+id)).json()).exam.question_ids.length,2);
  assert.deepEqual(errors,[]);
  console.log('Quantity validation, layouts, random draw, saved template reuse and redraw OK');
}).catch(error=>{
  console.error(stage,error.name,error.stack?.split('\n').find(line=>line.includes('paper-smoke.cjs')));
  process.exitCode=1;
});
