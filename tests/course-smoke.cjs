// Uses the desktop smoke harness with its own seed database and random port.
const assert=require('node:assert/strict');
const {smoke}=require('./desktop-smoke.cjs');
const screens=[
  ['/teacher/courses','main [aria-label="我教的课"] li'],
  ['/teacher/courses/1','text=发起签到'],
  ['/teacher/courses/1/graph','main aside button'],
  ['/student/courses','main ul[aria-label="我学的课"] li'],
  ['/student/attendance','text=暂无课堂签到'],
  ['/student/knowledge-graph','main input[placeholder="搜索知识点"]'],
  ['/teacher/materials','main input[placeholder="材料标题"]'],
  ['/teacher/questions/bank','main button[aria-label="编辑题目"]'],
  ['/teacher/ai-generate','text=候选题预览'],
  ['/teacher/grading-config','text=还没有批改规则'],
  ['/teacher/students','main tbody tr'],
  ['/teacher/students/3','main [role=tab]'],
  ['/student/learn','main input[placeholder="搜索材料标题或课程"]'],
  ['/student/recommend','main canvas'],
  ['/student/assistant','main textarea'],
  ['/student/notifications','text=欢迎使用溯光'],
  ['/student/profile','text=编辑资料'],
  ['/teacher/profile','text=编辑资料'],
  ['/teacher/discussion','text=还没有讨论'],
];
async function suite({browser,baseURL,checkLayout,loginRole,views}) {
  const errors=[];
  const [teacher,student]=await Promise.all(['teacher','student'].map(role=>loginRole(browser,baseURL,role,errors)));
  const click=(page,name)=>page.getByRole('button',{name,exact:true}).first().click();
  async function measure(page,url) {
    const screen='c-final'+url.replaceAll('/','-');
    for (const [w,h] of views) await checkLayout(page,screen,w,h);
    await page.setViewportSize({width:1366,height:768});
  }
  async function visit([url,locator]) {
    const page=url.startsWith('/teacher')?teacher:student;
    console.log('checking',url);
    await page.goto(url);
    await page.locator(locator).first().waitFor();
    await page.waitForTimeout(480);
    await measure(page,url);
  }
  for (const role of ['teacher','student']) {
    for (const screen of screens.filter(([url])=>url.startsWith('/'+role+'/'))) await visit(screen);
  }
  await click(teacher,'发布讨论');
  await teacher.getByPlaceholder('标题（120 字内）').fill('课堂讨论回归');
  await teacher.locator('main textarea').fill('举一个课堂中学到的例子');
  await click(teacher,'发布');
  await teacher.getByRole('link',{name:'课堂讨论回归'}).click();
  await teacher.getByRole('heading',{name:'课堂讨论回归'}).waitFor();
  await teacher.getByPlaceholder(/写下你的看法/).waitFor();
  await teacher.locator('[data-sonner-toast]').first().waitFor({state:'hidden'});
  await measure(teacher,'/teacher/discussion/1');
  await teacher.getByPlaceholder(/写下你的看法/).fill('第一条回复');
  await click(teacher,'回复');
  await teacher.getByText('第一条回复',{exact:true}).first().waitFor();
  await click(teacher,'返回讨论');
  await teacher.getByRole('link',{name:'课堂讨论回归'}).waitFor();
  console.log('Discussion OK');
  const response=(page,fragment,method='POST')=>page.waitForResponse(r=>r.request().method()===method && r.url().includes(fragment));
  const field=(page,name)=>page.getByPlaceholder(name).first();
  const choose=async (page,control,index)=>{
    await control.click();
    await page.getByRole('option').nth(index).click();
  };

  await teacher.goto('/teacher/courses/1');
  await click(teacher,'发起签到');
  const code=await teacher.locator('main strong').filter({hasText:/^\d{6}$/}).first().innerText();
  await student.goto('/student/attendance');
  const codeField=field(student,'六位码');
  await codeField.fill(code==='123456'?'000000':'123456');
  const rejected=response(student,'/api/attendance');
  await click(student,'立即签到');
  assert.ok((await rejected).status()>=400);
  await codeField.fill(code);
  await click(student,'立即签到');
  await student.getByText('签到成功',{exact:true}).first().waitFor();
  await click(teacher,'刷新名单');
  await teacher.getByText(/到课 1 .*请假/).first().waitFor();
  teacher.once('dialog',d=>d.accept());
  await click(teacher,'结束签到');
  const download=teacher.waitForEvent('download');
  await click(teacher,'导出名单');
  assert.ok((await download).suggestedFilename().endsWith('.csv'));
  const attendance=teacher.getByRole('combobox',{name:/考勤调整/}).nth(1);
  teacher.once('dialog',d=>d.accept());
  await attendance.click();
  await teacher.getByRole('option',{name:'请假'}).click();
  await teacher.getByText(/请假 1/).first().waitFor();
  await click(teacher,'互动');
  await click(teacher,'发起互动');
  await click(teacher,'抢答');
  await click(teacher,'立即发起');
  await click(student,'互动');
  await click(student,'立即抢答');
  await teacher.getByRole('button',{name:/奖励积分$/}).first().click();
  teacher.once('dialog',d=>d.accept());
  await teacher.getByRole('button',{name:/撤回奖励$/}).first().click();
  await teacher.getByText('已撤回',{exact:true}).first().waitFor();
  console.log('Attendance, export, correction, buzz, reward and revoke OK');

  await teacher.goto('/teacher/materials?course_id=1');
  await click(teacher,'预览');
  await teacher.keyboard.press('Escape');
  const material=teacher.getByPlaceholder('材料标题',{exact:true}).first();
  await material.fill('材料回归');
  teacher.once('dialog',d=>d.dismiss());
  await choose(teacher,teacher.getByRole('combobox').first(),1);
  assert.equal(await material.inputValue(),'材料回归');
  const saved=response(teacher,'/api/teacher/materials','PUT');
  await click(teacher,'保存修改');
  assert.ok((await saved).ok());
  await teacher.reload();
  await teacher.locator('input[value="材料回归"]').first().waitFor();
  await student.goto('/student/courses?course_id=1');
  await field(student,'搜索本课材料或作业').fill('材料回归');
  const link=student.getByRole('link',{name:/材料回归/}).first();
  const target=new URL(await link.getAttribute('href'),baseURL);
  assert.equal(target.searchParams.get('course_id'),'1');
  await link.click();
  await student.getByRole('heading',{name:'材料回归'}).waitFor();
  const recorded=response(student,'/api/student/behavior');
  await student.keyboard.press('Escape');
  assert.ok((await recorded).ok());
  await student.getByRole('dialog').waitFor({state:'hidden'});
  for (const legacy of ['today','materials']) {
    await student.goto('/student/'+legacy+target.search+'&knowledge_point_id=1');
    await student.waitForURL(url=>url.pathname==='/student/learn');
    const actual=new URL(student.url()).searchParams;
    assert.equal(actual.get('material_id'),target.searchParams.get('material_id'));
    assert.equal(actual.get('knowledge_point_id'),'1');
    assert.equal(actual.get('course_id'),'1');
    await student.getByRole('heading',{name:'材料回归'}).waitFor();
  }
  await student.goto('/student/announcements?aid=1');
  await student.waitForURL(url=>url.pathname==='/student/notifications');
  assert.equal(new URL(student.url()).searchParams.get('aid'),'1');
  await field(student,'搜索公告或教师').waitFor();
  console.log('Materials and all three legacy URLs OK');
  // A short document has no scroll event. The next action must still persist reading.
  await student.route('**/api/student/materials',r=>r.fulfill({json:{success:true,data:[
    {id:Number(target.searchParams.get('material_id')),type:'document',title:'短文回归',content:'一段文字',course_id:1,course_name:'演示'},
  ]}}),{times:1});
  await student.goto(target.href);
  await student.getByRole('heading',{name:'短文回归'}).waitFor();
  await student.waitForTimeout(5100);
  const recordedShort=response(student,'/api/student/behavior');
  await student.getByRole('dialog').getByRole('button',{name:'复习错题'}).click();
  const short=await recordedShort;
  assert.ok(short.ok() && short.request().postDataJSON().is_completed);
  await student.waitForURL(u=>u.pathname==='/student/errors');


  await teacher.goto('/teacher/questions/bank');
  await teacher.getByLabel('编辑题目').first().waitFor();
  const bank='/api/teacher/questions/bank';
  const all=(await (await teacher.request.get(bank+'?pageSize=500')).json()).data.questions;
  const first=(await (await teacher.request.get(bank+'?pageSize=15')).json()).data.questions;
  const hidden=all.find(q=>q.content.length<200 && !first.some(r=>r.content.includes(q.content)));
  assert.ok(hidden);
  await click(teacher,'本页全选');
  const matched=response(teacher,'&q=','GET');
  await field(teacher,'搜索题目内容').fill(hidden.content);
  const results=(await (await matched).json()).data;
  assert.ok(results.questions.some(q=>q.id===hidden.id));
  await teacher.getByLabel('编辑题目').first().click();
  const questionDialog=teacher.getByRole('dialog');
  await questionDialog.waitFor();
  const typeTrigger=questionDialog.getByRole('combobox',{name:'题型',exact:true});
  await questionDialog.evaluate(el=>Promise.allSettled(el.getAnimations().map(animation=>animation.finished)));
  const triggerBox=await typeTrigger.boundingBox();
  await typeTrigger.click();
  const questionTypes=teacher.getByRole('listbox');
  await questionTypes.waitFor();
  await questionTypes.evaluate(el=>Promise.allSettled(el.getAnimations().map(animation=>animation.finished)));
  const popupBox=await questionTypes.boundingBox();
  assert.ok(Math.abs(triggerBox.x-popupBox.x)<5 && popupBox.height<=260);
  await teacher.keyboard.press('Escape');
  const pointName='浏览器验收知识点 '+Date.now();
  await questionDialog.getByRole('textbox',{name:'搜索或输入知识点名称'}).fill(pointName);
  const created=response(teacher,'/api/teacher/knowledge-points','POST');
  await questionDialog.getByRole('button',{name:'添加',exact:true}).click();
  assert.ok((await created).ok());
  await questionDialog.getByRole('combobox',{name:'选择知识点'}).getByText(pointName).waitFor();
  await teacher.keyboard.press('Escape');
  assert.equal(await teacher.getByText('清空选择').count(),0);
  await teacher.goto('/teacher/ai-generate?course_id=1');
  await teacher.getByText('候选题预览').waitFor();
  await choose(teacher,teacher.getByRole('combobox').nth(1),0);
  await teacher.route('**/api/ai/generate-questions',route=>route.fulfill({status:503,json:{success:false,error:'模拟生成服务暂不可用'}}),{times:1});
  await click(teacher,'生成题目');
  await teacher.getByText('模拟生成服务暂不可用').first().waitFor();
  // Keep writes real, replace only the inference response.
  await teacher.route('**/api/ai/generate-questions',async route=>{
    const {course_id,knowledge_point_id}=route.request().postDataJSON();
    const generated=[1,2].map(i=>({
      course_id,knowledge_point_id,question_type:'single_choice',difficulty:'medium',
      content:'课程选题回归样例第'+i+'题',answer:'A',options:['A. 甲','B. 乙','C. 丙','D. 丁'],
      analysis:'模拟生成的测试样例',default_score:5
    }));
    await route.fulfill({json:{success:true,data:{generated}}});
  },{times:1});
  await click(teacher,'生成题目');
  await teacher.getByTitle('勾选后才会入库').last().uncheck();
  await teacher.route('**/api/ai/generate-questions',route=>route.fulfill({
    status:503,json:{success:false,error:'模拟替换失败'},
  }),{times:1});
  teacher.once('dialog',d=>d.accept());
  await click(teacher,'重新生成');
  await teacher.getByText('模拟替换失败').waitFor();
  assert.equal(await teacher.getByTitle('勾选后才会入库').count(),2);
  assert.ok(!(await teacher.getByTitle('勾选后才会入库').last().isChecked()));
  const written=response(teacher,bank);
  await click(teacher,'确认入库');
  assert.ok((await written).ok());
  await teacher.getByText(/已入库 1 题/).first().waitFor();
  const checkBank=await teacher.request.get(bank+'?q='+encodeURIComponent('课程选题回归样例'));
  assert.equal((await checkBank.json()).data.total,1);
  // Keep the unselected row, then exercise a partial write on a new batch.
  await teacher.route('**/api/ai/generate-questions',async route=>{
    const {course_id,knowledge_point_id}=route.request().postDataJSON();
    const generated=[1,2].map(i=>({course_id,knowledge_point_id,question_type:'single_choice',difficulty:'medium',
      content:'部分入库重试回归'+i,answer:'B',options:{A:'甲',B:'乙',C:'丙',D:'丁'},analysis:'模拟',default_score:5}));
    await route.fulfill({json:{success:true,data:{generated}}});
  },{times:1});
  teacher.once('dialog',d=>d.accept());
  await click(teacher,'重新生成');
  await teacher.getByText('部分入库重试回归2',{exact:true}).waitFor();
  let attempts=0;
  const intercept=route=>++attempts===2?route.fulfill({status:503,json:{error:'模拟单题入库失败'}}):route.continue();
  await teacher.route('**/api/teacher/questions/bank',intercept);
  await click(teacher,'确认入库');
  await teacher.getByText(/1 题入库失败/).waitFor();
  assert.equal(await teacher.getByTitle('勾选后才会入库').count(),1);
  assert.ok(await teacher.getByTitle('勾选后才会入库').isChecked());
  await click(teacher,'确认入库');
  await teacher.getByText('已入库 2 题',{exact:true}).waitFor();
  assert.equal(attempts,3);
  await teacher.unroute('**/api/teacher/questions/bank',intercept);
  const synthetic='独立键值选项回归';
  const inserted=await teacher.request.post(bank,{data:{
    course_id:all[0].course_id,knowledge_point_id:all[0].knowledge_point_id,
    question_type:'single_choice',difficulty:'medium',content:synthetic,default_score:10,
    options:{A:'键值一',B:'键值二',C:'键值三',D:'键值四'},answer:'B',source:'ai',
  }});
  assert.ok(inserted.ok());
  await teacher.goto('/teacher/questions/bank');
  await field(teacher,'搜索题目内容').fill(synthetic);
  await teacher.getByText(synthetic,{exact:true}).waitFor();
  await click(teacher,'编辑题目');
  const editor=teacher.getByRole('dialog');
  assert.equal(await editor.getByLabel('选项 B',{exact:true}).inputValue(),'键值二');
  await editor.getByLabel('选项 B',{exact:true}).fill('修改后的键值');
  const savedQuestion=response(teacher,bank,'PUT');
  await click(teacher,'保存修改');
  assert.ok((await savedQuestion).ok());
  await editor.waitFor({state:'hidden'});
  await teacher.setViewportSize({width:390,height:844});
  await click(teacher,'新增题目');
  await editor.getByRole('combobox').nth(2).click();
  await teacher.getByRole('option',{name:'实验题'}).click();
  const region=editor.getByRole('region',{name:'题目编辑表单'});
  await editor.getByText('实验结论',{exact:true}).waitFor();
  await region.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const positions=await editor.evaluate(el=>{
    const box=el.querySelector('[role=region]');
    const last=Array.from(el.querySelectorAll('textarea')).at(-1);
    const footer=el.querySelector('footer').getBoundingClientRect();
    return [box.scrollTop>0,last.getBoundingClientRect().bottom<=footer.top,footer.bottom<=innerHeight];
  });
  assert.deepEqual(positions,[true,true,true]);
  await click(teacher,'取消');
  await teacher.setViewportSize({width:1366,height:768});
  await teacher.reload();
  await field(teacher,'搜索题目内容').fill(synthetic);
  await teacher.getByText(synthetic,{exact:true}).click();
  await teacher.getByRole('listitem').filter({hasText:/^B\.\s*修改后的键值$/}).waitFor();
  await teacher.goto('/teacher/grading-config');
  await click(teacher,'新建规则');
  await teacher.locator('#sample-score').fill('92');
  await teacher.getByText('对应等级 · 优秀').waitFor();
  await teacher.getByPlaceholder(/如：Python/).fill('教学规则回归');
  await click(teacher,'保存规则');
  await teacher.getByText('教学规则回归',{exact:true}).first().waitFor();
  console.log('Question search, editor, simulated generation failure and grading rules OK');

  await teacher.goto('/teacher/students/3');
  await teacher.route('**/api/ai/report',route=>route.fulfill({json:{success:true,data:{
    report:'模拟报告正文',avg:70,avgMastery:75,errorCount:2
  }}}),{times:1});
  for(const name of ['作业历史','知识掌握','错题分析','六维能力雷达']){
    await teacher.getByRole('tab',{name}).click();
    await teacher.locator('[role=tabpanel] canvas').first().waitFor();
  }
  await click(teacher,'AI 生成学情报告');
  const report=teacher.waitForEvent('download');
  await click(teacher,'导出 Word');
  assert.ok((await report).suggestedFilename().endsWith('.doc'));
  await verifyMaps(teacher,student);
  await teacher.goto('/teacher/courses/1/graph');
  const teacherSearch=field(teacher,'搜索知识点');
  await teacherSearch.fill('unit-no-results');
  await teacher.getByText('未找到知识点').waitFor();
  await click(teacher,'重置');
  await teacher.locator('main aside button').first().waitFor();

  await student.goto('/student/knowledge-graph?course_id=1&focus_kp=1');
  await student.getByText('知识点详情',{exact:true}).waitFor();
  await student.keyboard.press('Escape');
  await choose(student,student.getByRole('combobox',{name:'图谱课程'}),1);
  await student.waitForURL(url=>!url.searchParams.has('focus_kp') && url.searchParams.has('course_id'));
  for(const [page,role] of [[student,'student'],[teacher,'teacher']]){
    await page.goto('/'+role+'/profile');
    await click(page,'编辑资料');
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await click(page,'修改密码');
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
  }
  console.log('Report export with fixture, course graphs and profile dialogs OK');
  await student.goto('/student/recommend?tab=weak');
  await student.locator('nav[aria-label="个性化推荐"] button[aria-pressed=true]').filter({hasText:'薄弱分析'}).waitFor();
  await click(student,'知识掌握');
  await student.waitForURL(url=>url.searchParams.get('tab')==='mastery');
  await student.goto('/student/assistant');
  await student.getByRole('button',{name:/理解概念/}).first().click();
  await student.locator('main input[type=file]').setInputFiles([1,2,3].map(i=>({
    name:'demo-'+i+'.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic'),
  })));
  await student.getByText(/每轮最多上传/).waitFor();
  assert.equal(await student.getByLabel('移除附件').count(),2);
  await student.getByLabel('移除附件').first().click();
  await student.getByLabel('移除附件').first().click();
  const question=student.getByLabel('课程问题');
  assert.ok((await question.inputValue()).length>0);
  await question.press('Shift+Enter');
  assert.ok((await question.inputValue()).includes('\n'));
  await student.route('**/api/ai/assistant/stream',route=>route.fulfill({
    status:200,contentType:'text/event-stream',body:'data: {"delta":"模拟未完成的消息"}\n\n'
  }),{times:1});
  await click(student,'发送问题');
  await student.getByText(/回复中断/).first().waitFor();
  await student.route('**/api/ai/assistant/session*',route=>route.fulfill({status:503,json:{success:false}}),{times:1});
  await click(student,'清空对话');
  await click(student,'确认清空');
  await student.getByText('清空失败，请刷新后重试').first().waitFor();
  await student.getByText(/模拟未完成的消息/).first().waitFor();
  console.log('Recommendation tabs and simulated stream interruption OK');
  await student.route('**/api/ai/assistant',r=>r.fulfill({json:{success:true,data:[{id:91,title:'甲组'},{id:92,title:'乙组'}]}}));
  await student.route('**/api/ai/assistant/session*',r=>r.fulfill({json:{success:true,data:{messages:[]}}}));
  await student.goto('/student/assistant');
  await click(student,'甲组');
  await question.fill('未发送测试');
  await click(student,'乙组');
  assert.equal(await question.inputValue(),'');
  await click(student,'甲组');
  assert.equal(await question.inputValue(),'未发送测试');
  await student.route('**/api/ai/assistant/session*',r=>r.fulfill({status:503,json:{success:false}}),{times:1});
  await click(student,'乙组');
  await student.getByText('会话加载失败',{exact:true}).waitFor();
  assert.ok(await question.isDisabled());
  await click(student,'重新加载消息');
  await question.fill('重试成功');

  let calls=0;
  await student.route('**/api/student/practice/generate',r=>{
    calls++;
    if(calls===1)return r.fulfill({status:503,json:{error:'模拟生成失败'}});
    return r.fulfill({json:{success:true,data:{practice_id:'demo',questions:[
      {index:0,content:'示例',options:{A:'甲',B:'乙'}},
    ]}}});
  });
  await student.goto('/student/errors');
  await click(student,'举一反三');
  const dialog=student.getByRole('dialog');
  await dialog.getByText('模拟生成失败').waitFor();
  await student.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await click(student,'举一反三');
  const choice=dialog.getByRole('radio').first();
  await choice.check();
  await student.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await click(student,'查看练习');
  assert.ok(await choice.isChecked());
  assert.equal(calls,2);
  console.log('Draft isolation, history retry, practice retry and resume OK');
  assert.deepEqual(errors,[]);
}
smoke(suite).catch(error=>{
  console.error(error.name,error.name==='AssertionError'?error.message.slice(0,90):'',
    error.stack?.split('\n').filter(line=>line.includes('course-smoke')||line.includes('desktop-smoke')).slice(0,2));
  process.exitCode=1;
});

async function verifyMaps(teacher,student){
  await teacher.goto('/teacher/courses/1/graph');
  const relation=teacher.locator('main svg [role=button]').first();
  await relation.waitFor();
  await teacher.waitForTimeout(250);
  await student.goto('/student/knowledge-graph?course_id=1');
  await student.locator('main svg [role=button]').first().waitFor();
  assert.equal(await student.getByRole('button',{name:'环图',exact:true}).getAttribute('aria-pressed'),'true');
  await student.locator('main svg .main-g > circle').first().waitFor();
  await student.getByRole('button',{name:'脉络',exact:true}).click();
  await student.locator('main svg [data-node] rect').first().waitFor();
  for (const [key,page] of [['teacher',teacher],['student',student]]) {
    for(const [width,height] of [[1366,768],[390,844]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(360);
      if(process.env.TL_SCREENSHOTS) await page.screenshot({path:process.env.TL_SCREENSHOTS+'/map-'+key+'-'+width+'.png'});
      if (width===390 && key==='student') {
        await student.getByTitle('更多图谱工具').click();
        await student.getByRole('button',{name:'章节导航'}).click();
        await student.locator('main aside button').last().click();
        await student.waitForFunction(()=>{
          const svg=document.querySelector('main svg[aria-label="课程知识脉络"]');
          const bounds=svg.getBoundingClientRect();
          const node=Array.from(svg.querySelectorAll('[aria-expanded=true]')).at(-1).getBoundingClientRect();
          return node.left>=bounds.left && node.right<=bounds.right &&
            Math.abs(node.y+node.height/2-bounds.y-bounds.height/2)<1;
        });
        await student.getByTitle('适应画布').click();
      }
      if(width===1366)assert.ok(await page.evaluate(()=>{
        const boxes=Array.from(document.querySelectorAll('main svg [data-node] rect'),el=>el.getBoundingClientRect());
        return boxes.length>2 && boxes.every((a,i)=>boxes.slice(i+1).every(b=>a.right<=b.left||a.left>=b.right||a.top>=b.bottom||a.bottom<=b.top));
      }));
    }
    await page.setViewportSize({width:1366,height:768});
  }
  const button=(page,name)=>page.getByRole('button',{name,exact:true}).first();
  await button(teacher,'放大图谱').click();
  await button(teacher,'适应画布').click();
  const old=await teacher.locator('main h2').first().textContent();
  await relation.click();
  await teacher.waitForFunction(old=>document.querySelector('main h2')?.textContent!==old,old);
  const point=student.locator('main svg [role=button]').filter({hasText:'变量与数据类型'}).first();
  await point.focus();
  await student.keyboard.press('Enter');
  await student.getByText('知识点详情',{exact:true}).waitFor();
  await student.keyboard.press('Escape');
  const search=student.getByPlaceholder('搜索知识点');
  await search.fill('变量');
  await search.press('Enter');
  const details=student.getByRole('dialog',{name:'知识点详情'});
  await details.waitFor();
  await details.getByText('变量与数据类型',{exact:true}).waitFor();
  await student.keyboard.press('Escape');
  await details.waitFor({state:'hidden'});
  await button(student,'适应画布').click();
  const chapters=student.locator('main svg [aria-expanded=true]');
  const nodes=student.locator('main svg [data-node]');
  const total=await nodes.count();
  await chapters.first().click();
  assert.ok(await nodes.count()<total);
  await student.locator('main svg [aria-expanded=false]').first().click();
  assert.equal(await nodes.count(),total);
  for (const mode of ['环图','树图','脉络']) {
    await student.getByRole('button',{name:mode,exact:true}).click();
    await student.locator(mode==='脉络'?'main svg [data-node]':'main svg .nodes').first().waitFor();
    if (mode!=='脉络') {
      await student.waitForFunction(mode=>document.querySelector('main svg .nodes') &&
        (mode==='环图')===!!document.querySelector('main svg .main-g > circle'),mode);
      assert.ok(await student.evaluate(()=>{
        const labels=Array.from(document.querySelectorAll('main svg .nodes text'))
          .filter(el=>!['−','+'].includes(el.textContent)).map(el=>el.getBoundingClientRect());
        return labels.length>=10 && labels.every((a,i)=>labels.slice(i+1)
          .every(b=>a.right<=b.left||a.left>=b.right||a.bottom<=b.top+1||a.top>=b.bottom-1));
      }),mode+' labels overlap');
    }
  }
  const tools=student.getByTitle('更多图谱工具');
  await tools.click();
  await student.getByRole('button',{name:'全屏',exact:true}).click();
  await student.waitForFunction(()=>!!document.fullscreenElement);
  await student.getByRole('combobox',{name:'图谱课程'}).click();
  await student.getByRole('listbox').waitFor();
  assert.ok(await student.evaluate(()=>document.fullscreenElement?.contains(document.querySelector('[role=listbox]'))));
  await student.keyboard.press('Escape');
  if (await student.evaluate(()=>!!document.fullscreenElement)) {
    await tools.click();
    await student.getByRole('button',{name:'退出全屏',exact:true}).click();
  }
  await student.waitForFunction(()=>!document.fullscreenElement);
  await tools.click();
  const downloaded=student.waitForEvent('download');
  await student.getByTitle('导出SVG').click();
  assert.ok((await downloaded).suggestedFilename().endsWith('.svg'));
  console.log('Student and teacher knowledge maps OK');
}
