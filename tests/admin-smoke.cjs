// Run after pnpm build. Each suite gets a new private seed and backup directory.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {smoke}=require('./desktop-smoke.cjs');
const screens=[
  ['', 'text=暂无调用记录'],
  ['/dashboard','main canvas'],
  ['/grading-queue','main tbody tr'],
  ['/organization','main button[aria-pressed=true]'],
  ['/courses','main tbody tr'],
  ['/logs','main tbody tr'],
  ['/backup','text=还没有快照'],
  ['/settings','main #ai_model'],
];

async function suite({browser,baseURL,loginRole,views,checkLayout,backupDir}) {
  const errors=[];
  const page=await loginRole(browser,baseURL,'admin',errors);
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  const click=name=>button(name).click();
  const choose=async(label,name)=>{
    await page.getByRole('combobox',{name:label}).click();
    const choices=page.getByRole('option',name?{name,exact:true}:{});
    await choices.first().click();
  };
  const post=async(name,url,status=200)=>{
    const response=page.waitForResponse(r=>r.request().method()==='POST' && r.url().includes(url));
    await click(name);
    const r=await response;
    assert.equal(r.status(),status);
    if (status===200 && (name==='确认恢复'||name==='发给自己测试')) return r.json();
  };
  await page.goto('/admin/analytics');
  await page.waitForURL('**/admin');
  for (const [slug,ready] of screens) {
    const url='/admin'+slug;
    console.log('checking',url);
    await page.goto(url);
    await page.locator(ready).first().waitFor();
    await page.waitForTimeout(450);
    for (const [w,h] of views) await checkLayout(page,'d-final'+url.replaceAll('/','-'),w,h);
    assert.ok(await page.locator('nav:visible a[aria-current=page]').count()<=1);
    if (slug==='/logs') {
      assert.ok(await page.getByLabel('开始日期').evaluate(el=>el.clientWidth>=140));
      await click('管理端导航');
      assert.equal(await page.locator('[role=dialog] a').count(),9);
      await page.keyboard.press('Escape');
    }
    if (['/logs','/courses','/grading-queue'].includes(slug)) {
      assert.ok(await page.locator('main [data-slot=table-container]').evaluate(el=>el.scrollWidth<=el.clientWidth));
    }
    await page.setViewportSize({width:1366,height:768});
    if (!slug) {
      const {data:{stats}}=await (await page.request.get('/api/admin/overview')).json();
      assert.ok(stats.totalQuestions>=640);
      const multi=page.getByText('多选题',{exact:true});
      assert.equal(await multi.count(),1);
      assert.equal(await multi.locator('..').locator('b').textContent(),String((stats.typeCount.multi_choice??0)+(stats.typeCount.multiple_choice??0)));
      assert.equal(await page.locator('main section').filter({hasText:'有效题型分布'}).locator('b')
        .evaluateAll(nodes=>nodes.reduce((sum,n)=>sum+Number(n.textContent),0)),stats.totalQuestions);
    }
    if (slug==='/dashboard') {
      await click('全屏');
      await button('退出全屏').waitFor();
      assert.ok(await page.evaluate(()=>document.fullscreenElement?.querySelectorAll('canvas').length===3));
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('main [role=img] canvas'))
        .every(el=>Math.abs(el.clientWidth-el.closest('[role=img]').clientWidth)<2));
      await click('退出全屏');
      await page.waitForFunction(()=>!document.fullscreenElement);
    }
    if (slug==='/grading-queue') {
      await click('筛选失败');
      await page.getByText('暂无符合条件的批改任务').waitFor();
      await click('重置');
      await page.locator('main tbody tr').first().waitFor();
      await choose('任务状态','已完成');
      await click('下一页');
      await page.waitForURL(/page=2/);
      await page.reload();
      const {pagination}=await (await page.request.get('/api/admin/grading-queue?status=completed')).json();
      assert.ok(pagination.totalPages>=2);
      await page.getByText('2 / '+pagination.totalPages,{exact:true}).waitFor();
      const first=page.locator('main tbody td').first();
      const id=await first.textContent();
      const refreshed=page.waitForResponse(r=>r.url().includes('grading-queue?') && r.url().includes('status=completed'));
      await click('刷新');
      await refreshed;
      assert.equal(await first.textContent(),id);
      await click('近 7 天趋势');
      await page.locator('[role=dialog] canvas').waitFor();
      await page.keyboard.press('Escape');
      await choose('任务状态','失败');
      await page.getByText('暂无符合条件的批改任务').waitFor();
    }
    if (slug==='/organization') {
      await click('删除福州大学');
      await post('确认删除','view=organization',409);
      await click('取消');
      await page.locator('[role=dialog]').waitFor({state:'detached'});
      for (const name of ['学校','学院','专业','班级']) {
        await click('新增'+name);
        await page.getByLabel('名称',{exact:true}).fill('验收'+name);
        await post('保存','view=organization');
        await page.locator('button[aria-pressed=true]').filter({hasText:'验收'+name}).waitFor();
      }
      await click('编辑验收班级');
      await page.getByLabel('名称',{exact:true}).fill('验收班级二');
      await post('保存','view=organization');
      await button('删除验收班级二').waitFor();
      await click('删除验收班级二');
      await post('确认删除','view=organization');
      await button('验收班级二').waitFor({state:'detached'});
    }
    if (slug==='/courses') {
      await click('新增课程');
      await page.getByLabel('课程名称').fill('验收课程');
      await choose('授课教师');
      await choose('授课班级');
      await post('保存待审核课程','view=courses');
      await page.getByText('验收课程',{exact:true}).waitFor();
      await click('编辑');
      await page.getByLabel('课程名称').fill('改名验收课程');
      await post('保存','view=courses');
      await page.getByText('改名验收课程',{exact:true}).waitFor();
      await choose('课程状态','全部状态');
      const row=page.locator('main tbody tr').filter({hasText:'改名验收课程'});
      for (const [name,confirm,result] of [['审核上架','审核并上架','已上架'],['下架','下架','已下架'],['归档','归档','已归档']]) {
        if(name==='审核上架') await row.getByRole('button',{name,exact:true}).click();
        else {
          await row.getByRole('button',{name:'更多操作'}).click();
          await page.getByRole('dialog').getByRole('button',{name,exact:true}).click();
        }
        await page.getByText(/名学生、.*份作业/).waitFor();
        await post('确认'+confirm,'view=courses');
        await row.getByText(result,{exact:true}).waitFor();
      }
    }
    if (slug==='/logs') {
      await page.getByLabel('开始日期').fill('2026-04-02');
      await page.getByLabel('结束日期').fill('2026-04-01');
      assert.ok(await button('查询').isDisabled() && await button('导出筛选结果').isDisabled());
      await click('重置');
    }
    if (slug==='/backup') {
      await post('创建快照','/snapshots');
      const id=await page.locator('main li code').first().innerText();
      const file=path.join(backupDir,id,'tracinglight.db');
      const original=fs.readFileSync(file);
      const download=page.waitForEvent('download');
      await click('校验并下载');
      const saved=await download;
      assert.equal(saved.suggestedFilename(),id+'.db');
      assert.ok(fs.readFileSync(await saved.path()).equals(original));
      console.log('Snapshot download OK');
      await click('恢复到新库');
      await page.keyboard.press('Escape');
      await click('恢复到新库');
      const {copy}=await post('确认恢复','/snapshots');
      await page.getByText(/当前库未切换/).waitFor();
      assert.ok(fs.readFileSync(path.join(backupDir,copy)).equals(original));
      fs.appendFileSync(file,'fixture');
      await click('恢复到新库');
      await post('确认恢复','/snapshots',409);
      await page.getByText(/快照校验值与清单不符/).waitFor();
      assert.equal(fs.readdirSync(backupDir).filter(name=>name.startsWith('restored-')).length,1);
      assert.ok((await (await page.request.get('/api/admin/logs?action=restore')).json()).data.total===1);
    }
    if (slug==='/settings') {
      const field=page.getByLabel('输入单价');
      await field.fill('-1');
      await post('保存全部修改','/config',400);
      await page.getByText(/单价应为非负数字/).waitFor();
      await field.fill('1.25');
      await post('保存全部修改','/config');
      await page.reload();
      assert.equal(await field.inputValue(),'1.25');
      const toggle=page.getByRole('switch',{name:'发起签到'});
      await toggle.click();
      await page.locator('button[role=switch][aria-checked=false]').first().waitFor();
      const notice=await post('发给自己测试','/config');
      assert.ok(notice.id);
      assert.match(await (await page.request.get('/api/notifications')).text(),/站内通知测试/);
    }
  }
  assert.deepEqual(errors,[]);
  console.log('Admin navigation, layout and mutations OK');
}

// Before server startup, add synthetic edge cases only to the private sql.js seed.
async function prepare(file) {
  const SQL=await require('sql.js')();
  const db=new SQL.Database(fs.readFileSync(file));
  try {
    db.run("insert into system_config(key,value) values('ai_api_key','private-fixture')");
    db.run("update grading_task set status='failed',error_message='测试任务超时',created_at=CURRENT_TIMESTAMP where id=1");
    db.run("update grading_task set created_at=CURRENT_TIMESTAMP where id=2");
    for (let i=0;i<23;i++) db.run("insert into audit_log(operator_name,action,detail) values('reviewer','login',?)",['row-'+i]);
    db.run("insert into model_usage(day,model,cost,bytes) values('2026-01-01','demo',NULL,1000),('2026-01-02','demo',0.25,2000)");
    fs.writeFileSync(file,db.export());
  } finally {db.close();}
}
async function edgeCases({browser,baseURL,loginRole}) {
  const errors=[];
  const page=await loginRole(browser,baseURL,'admin',errors);
  const click=name=>page.getByRole('button',{name,exact:true}).first().click();
  await page.goto('/admin');
  await page.getByText('暂无计价',{exact:true}).waitFor();
  await page.getByText('¥0.25000',{exact:true}).waitFor();
  const config='/api/admin/config';
  const readConfig=async()=>{
    const result=await page.request.get(config);
    assert.equal(result.status(),200);
    assert.ok(!(await result.text()).includes('private-fixture'));
    const secret=(await result.json()).data.find(row=>row.key==='ai_api_key');
    assert.ok(secret.configured && secret.value==='');
  };
  await readConfig();
  await page.goto('/admin/settings');
  assert.equal(await page.getByLabel('API 密钥').inputValue(),'');
  await page.getByLabel('输出单价').fill('1.00');
  const saved=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith(config));
  await click('保存全部修改');
  assert.equal((await saved).postDataJSON().key,'rate_output');
  await page.getByText('暂无未保存的修改').waitFor();
  await readConfig();
  console.log('Usage and masked settings OK');

  await page.goto('/admin/logs');
  await page.getByPlaceholder('搜索操作人').fill('reviewer');
  await click('查询');
  await page.getByText('共 23 条').waitFor();
  await click('下一页');
  await page.getByText('2 / 2').waitFor();
  const download=page.waitForEvent('download');
  await click('导出筛选结果');
  const csv=fs.readFileSync(await (await download).path(),'utf8');
  assert.equal(csv.split('\r\n').length,24);
  assert.ok(csv.includes('"row-0"') && csv.includes('"row-22"') && !csv.includes('update_config'));
  console.log('Cross-page CSV OK');

  const queue='/api/admin/grading-queue';
  const data=await (await page.request.get(queue)).json();
  assert.ok(data.overTimeTrend.at(-1).completed>=1);
  await page.goto('/admin/grading-queue?status=failed');
  await click('失败原因');
  await page.getByText('测试任务超时').waitFor();
  await click('强制完成');
  await page.getByRole('spinbutton').fill('0');
  const done=page.waitForResponse(r=>r.url().endsWith(queue+'/repair'));
  await click('确认强制完成');
  assert.equal((await done).status(),200);
  await page.getByText('暂无符合条件的批改任务').waitFor();
  const {pagination}=await (await page.request.get(queue+'?status=completed')).json();
  const latest=await (await page.request.get(queue+'?status=completed&page='+pagination.totalPages)).json();
  assert.ok(latest.list.some(row=>row.id===1 && row.totalScore===0));
  assert.equal((await page.request.post(queue+'/repair',{data:{task_id:1,action:'retry'}})).status(),409);
  assert.deepEqual(errors,[]);
  console.log('Failure details and zero score OK');
}
smoke(suite).then(()=>smoke(edgeCases,prepare)).catch(err=>{
  console.error(err.name,err.stack?.split('\n').filter(line=>line.includes('admin-smoke.cjs')).join(' '));
  process.exitCode=1;
});
