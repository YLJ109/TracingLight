// Run against the isolated synthetic seed via the desktop harness.
const assert=require('node:assert/strict');
const path=require('node:path');
const {smoke}=require('./desktop-smoke.cjs');

let stage='login';
smoke(async({browser,baseURL,loginRole})=>{
  const errors=[];
  const teacher=await loginRole(browser,baseURL,'teacher',errors);
  await teacher.goto('/teacher/questions/bank?course_id=1');
  const button=name=>teacher.getByRole('button',{name,exact:true}).first();
  const dialog=teacher.getByRole('dialog');
  const topic=async()=>{
    await dialog.getByRole('combobox',{name:'默认知识点'}).click();
    await teacher.getByRole('option',{name:'变量与数据类型',exact:true}).first().click();
  };
  async function preview(kind) {
    const download=teacher.waitForEvent('download');
    await dialog.getByRole('link',{name:kind==='xlsx'?'Excel 模板':'Word 模板'}).click();
    const saved=await download;
    assert.equal(saved.suggestedFilename(),'questions.'+kind);
    await dialog.getByLabel('题目文件').setInputFiles({name:saved.suggestedFilename(),mimeType:'application/octet-stream',buffer:require('node:fs').readFileSync(await saved.path())});
    await button('预览校验').click();
  }
  const read=async()=> (await (await teacher.request.get('/api/teacher/questions/bank?course_id=1')).json()).data.total;
  const before=await read();
  stage='xlsx preview';
  await button('批量导入').click();
  await topic();
  await preview('xlsx');
  await dialog.getByText(/全部通过/).waitFor();
  await dialog.locator('summary').click();
  await dialog.getByText(/答案 B/).waitFor();
  for (const [width,height] of [[1366,768],[390,844],[320,640]]) {
    await teacher.setViewportSize({width,height});
    await button('确认导入').waitFor();
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.ok(await button('确认导入').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
    if(process.env.TL_SCREENSHOTS) await teacher.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'import-'+width+'.png'),animations:'disabled'});
  }
  assert.equal(await read(),before);
  stage='cancel';
  await button('取消').click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await read(),before);
  stage='docx commit';
  await button('批量导入').click();
  await topic();
  await preview('docx');
  await dialog.getByText(/全部通过/).waitFor();
  await button('确认导入').click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await read(),before+1);
  stage='duplicate guard';
  await button('批量导入').click();
  await topic();
  await preview('xlsx');
  await dialog.getByText(/题库已有相同题干/).waitFor();
  assert.ok(await button('确认导入').isDisabled());
  assert.deepEqual(errors,[]);
  console.log('Excel and Word templates, preview, cancel, commit and duplicate refusal OK');
}).catch(e=>{
  console.error(stage,e.name,e.stack?.split('\n').find(line=>line.includes('question-import-smoke.cjs')));
  process.exitCode=1;
});
