// Uses desktop-smoke's fresh private seed and loopback server.
const assert=require('node:assert/strict');
const path=require('node:path');
const {smoke}=require('./desktop-smoke.cjs');

let stage='login';
smoke(async({browser,baseURL,loginRole})=>{
  const errors=[];
  const page=await loginRole(browser,baseURL,'admin',errors);
  const dialog=page.getByRole('dialog');
  const click=name=>page.getByRole('button',{name,exact:true}).first().click();
  const field=name=>dialog.getByLabel(name,{exact:true});
  const choose=async(label,name)=>{
    await page.getByRole('combobox',{name:label,exact:true}).click();
    await page.getByRole('option',name?{name,exact:true}:{}).first().click();
  };
  const save=async(status=200)=>{
    const wait=page.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith('/api/admin/semesters'));
    await click('保存学期');
    assert.equal((await wait).status(),status);
    if(status===200) await dialog.getByRole('heading',{name:'学期管理'}).waitFor();
  };
  const inspect=async name=>{
    for(const [width,height] of [[1366,768],[390,844],[320,640]]) {
      await page.setViewportSize({width,height});
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth && el.clientHeight<=innerHeight));
      if(process.env.TL_SCREENSHOTS) await page.screenshot({path:path.join(process.env.TL_SCREENSHOTS,
        'semester-'+name+'-'+width+'.png'),animations:'disabled'});
    }
    await page.setViewportSize({width:1366,height:768});
  };
  const first='2031-2032-1',second='2031-2032-2';
  await page.goto('/admin/courses');
  await click('学期管理');
  await dialog.getByText(/暂无学期/).waitFor();
  stage='date validation and first term';
  await click('新增学期');
  await field('学年起始年份').fill('2031');
  await field('开始日期').fill('2031-09-01');
  await field('结束日期').fill('2031-08-01');
  await save(400);
  await dialog.getByText(/结束日期不能早于开始日期/).waitFor();
  await field('结束日期').fill('2032-01-15');
  await save();
  await dialog.locator('strong').filter({hasText:first}).waitFor();
  stage='second term and edit';
  await click('新增学期');
  await choose('学期序号','第二学期');
  await field('开始日期').fill('2032-02-16');
  await field('结束日期').fill('2032-07-01');
  assert.equal(await field('设为当前学期').isChecked(),false);
  await inspect('form');
  await save();
  await click('编辑学期 '+second);
  await field('结束日期').fill('2032-07-12');
  await save();
  await dialog.getByText(/2032-07-12/).waitFor();
  await click('设为当前');
  await dialog.locator('strong').filter({hasText:second}).waitFor();
  await inspect('list');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  stage='prefill, save and filter';
  await page.reload();
  await click('新增课程');
  assert.equal(await field('学期').inputValue(),second);
  await field('课程名称').fill('学期预填验收课');
  await choose('授课教师');
  await choose('授课班级');
  await click('保存待审核课程');
  const row=page.locator('main tbody tr').filter({hasText:'学期预填验收课'});
  await row.getByText(second,{exact:true}).waitFor();
  await choose('按学期筛选',first);
  await page.getByText('没有匹配的课程').waitFor();
  await choose('按学期筛选',second);
  await row.waitFor();
  stage='preserve old labels, verify audit';
  await click('学期管理');
  await click('设为当前');
  await dialog.locator('strong').filter({hasText:first}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await row.getByRole('button',{name:'编辑',exact:true}).click();
  assert.equal(await field('学期').inputValue(),second);
  await field('学期').fill('历史自由文本');
  await click('保存');
  await dialog.waitFor({state:'detached'});
  await choose('按学期筛选','历史自由文本');
  await row.getByText('历史自由文本').waitFor();
  await page.goto('/admin/logs');
  for(const title of ['新增学期','编辑学期','切换当前学期'])
    await page.locator('tbody').getByText(title,{exact:true}).first().waitFor();
  assert.deepEqual(errors,[]);
  console.log('Semester dates, validation, current term, course defaults, history, layout and audit OK');
}).catch(error=>{
  console.error(stage,error.name,error.stack?.split('\n').find(s=>s.includes('semester-smoke.cjs')));
  process.exitCode=1;
});
