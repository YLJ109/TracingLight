// Static synthetic usage plus a private seed. Never submits a model request.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {smoke} = require('./desktop-smoke.cjs');

let stage='seed';

async function prepare(file) {
  const SQL=await require('sql.js')();
  const db=new SQL.Database(fs.readFileSync(file));
  try {
    const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
    db.run('INSERT INTO model_usage(day,model,input,output,cost,bytes,cache_hit) VALUES(?,?,?,?,?,?,?)',[day,'synthetic-model',42,7,0.8,1200,12]);
    db.run("INSERT INTO model_usage_context(usage_id,feature,actor_id,actor_role,course_id) SELECT id,'generation',1,'teacher',1 FROM model_usage WHERE model='synthetic-model'");
    db.run('INSERT INTO model_usage(day,model,bytes) VALUES(?,?,?)',[day,'unpriced',1300]);
    fs.writeFileSync(file,db.export());
  } finally {db.close();}
}

smoke(async ({browser,baseURL,loginRole})=>{
  const errors=[];
  const admin=await loginRole(browser,baseURL,'admin',errors);
  const click=name=>admin.getByRole('button',{name,exact:true}).first().click();
  const save=async(label,value)=>{
    await admin.getByLabel(label,{exact:true}).fill(value);
    await click('保存全部修改');
    await admin.getByText('暂无未保存的修改').waitFor();
  };
  const shot=async id=>{
    if(process.env.TL_SCREENSHOTS) await admin.screenshot({path:path.join(process.env.TL_SCREENSHOTS,
      'budget-'+id+'-'+admin.viewportSize().width+'.png'),animations:'disabled'});
  };

  stage='settings validation';
  await admin.goto('/admin/settings');
  await admin.getByLabel('每日次数上限').fill('0.5');
  await click('保存全部修改');
  await admin.getByText(/每日次数上限须为非负整数/).waitFor();
  await save('每日次数上限','3');
  await save('每日费用上限','1');
  await save('缓存命中单价','0.04');
  await admin.reload();
  await admin.getByLabel('每日费用上限').waitFor();
  assert.equal(await admin.getByLabel('每日次数上限').inputValue(),'3');
  assert.equal(await admin.getByLabel('每日费用上限').inputValue(),'1');
  assert.equal(await admin.getByLabel('缓存命中单价').inputValue(),'0.04');

  stage='warning and pricing coverage';
  await admin.goto('/admin');
  const heading=admin.getByRole('heading',{name:'模型调用与存储'});
  await admin.getByText(/今日 AI 用量已达到预算的 80%/).waitFor();
  await admin.getByText(/当前模型未完整计价/).waitFor();
  await admin.getByText(/1 次未计价/).waitFor();
  await admin.getByText('按模型查看 Token').click();
  await admin.getByText('输入 42',{exact:true}).waitFor();
  await admin.getByText('输出 7',{exact:true}).waitFor();
  await admin.getByText('缓存命中 12',{exact:true}).waitFor();
  const download=admin.waitForEvent('download');
  await admin.getByRole('link',{name:'导出用量对账表'}).click();
  const statement=await download;
  assert.equal(statement.suggestedFilename(),'model-usage-30-days.csv');
  const csv=fs.readFileSync(await statement.path(),'utf8');
  assert.ok(csv.includes('"synthetic-model","1","1","42","12","30","0","7","1","0","0.8000000000"'));
  assert.doesNotMatch(csv,/teacher_0_0/);
  for (const [width,height] of [[1366,768],[390,844],[320,640]]) {
    await admin.setViewportSize({width,height});
    await heading.evaluate(el=>el.scrollIntoView({block:'start'}));
    assert.ok(await admin.locator('.page-surface').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await shot('warning');
  }

  stage='usage dimensions';
  const groups=admin.getByRole('region',{name:'近 30 天费用明细'});
  await groups.getByText('智能出题',{exact:true}).waitFor();
  await groups.getByText('未归属',{exact:true}).waitFor();
  for (const [label,match] of [['课程',/· #1$/],['账号',/teacher_0_0 · 教师/]]) {
    await groups.getByRole('combobox').click();
    await admin.getByRole('option',{name:'按'+label}).click();
    await groups.getByText(match).waitFor();
    const search=groups.getByPlaceholder('搜索'+label);
    await search.fill('unmatched fixture');
    await groups.getByText('没有匹配项').waitFor();
    await search.clear();
    await groups.getByText(match).waitFor();
  }
  await groups.evaluate(el=>el.scrollIntoView({block:'start'}));
  await shot('accounts');
  stage='count block and release';
  await admin.getByRole('link',{name:'设置预算'}).click();
  await admin.waitForURL('**/admin/settings#ai_daily_cost');
  await save('每日次数上限','2');
  await admin.goto('/admin');
  await admin.getByText(/今日 AI 额度已用完/).waitFor();
  await admin.goto('/admin/settings');
  await save('每日次数上限','0');
  await save('每日费用上限','');
  await admin.goto('/admin');
  await admin.getByText('未设预算',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Budget settings, warning, blocked state, unpriced model, reset and three viewports OK');
},prepare).catch(error=>{
  console.error(stage,error.name,error.stack?.split('\n').find(line=>line.includes('ai-budget-smoke.cjs')));
  process.exitCode=1;
});
