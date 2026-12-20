// Run after pnpm build. Uses a private seed database and installed Chrome.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { createServer } = require('node:net');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { chromium } = require('playwright');

const views = [[1366,768],[1920,1080],[1280,720],[1440,900],[390,844]];
const routes = {
  teacher: [['analytics','知识点掌握度'],['assignments/1/grade?studentId=3','学生作答']],
  admin: [['users','新增用户']],
  student: [['assignments','生生互评']],
};
const roleLabel = {teacher:'教师端',student:'学生端',admin:'管理端',ta:'助教端'};

async function checkLayout(page, screen, width, height) {
  await page.setViewportSize({ width, height });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  const metrics = await page.evaluate(() => {
    const surface = document.querySelector('.page-surface');
    const nav = document.querySelector('.app-shell > nav')?.getBoundingClientRect();
    const table = document.querySelector('[data-slot="table-container"]');
    const bottom = Math.min(innerHeight,table?.getBoundingClientRect().bottom ?? innerHeight);
    const rows = [...document.querySelectorAll('main tbody tr, main ul li, main ol li')]
      .filter(row => row.getBoundingClientRect().bottom <= bottom);
    return { covered:!!nav?.height && surface.getBoundingClientRect().bottom > nav.top+1,
      tableOverflow: table ? table.scrollWidth-table.clientWidth : 0,
      overflow:Math.max(surface.scrollWidth-surface.clientWidth,
      document.documentElement.scrollWidth-innerWidth), rows: rows.length };
  });
  assert.equal(metrics.overflow,0,screen+' overflows at '+width);
  assert.equal(metrics.covered,false,screen+' mobile navigation covers content at '+width);
  if (screen==='c-final-teacher-students') {
    assert.equal(metrics.tableOverflow,0,'Student details require horizontal scrolling at '+width);
  }
  if (width===1366) {
    if (screen==='users') assert.ok(metrics.rows>=10);
    if (screen==='assignments') assert.ok(metrics.rows>=7);
    if (screen==='analytics') assert.ok(metrics.rows>=3);
  }
  if (screen==='assignments-1-grade' && width>=1280) {
    const question = await page.locator('main [data-slot=card]').first().boundingBox();
    const score = await page.locator('#score').boundingBox();
    const save = await page.locator('main form button[type=submit]').boundingBox();
    assert.ok(question.y<=220 && score.x>=question.x+question.width);
    assert.ok(save.y+save.height<=height, 'Review action outside viewport');
    if(width>=1366) {
      const queue = await page.locator('main aside').first().boundingBox();
      assert.ok(queue.width<=224 && queue.x+queue.width<=question.x);
      assert.ok(Math.abs(queue.y-question.y)<2);
    }
    console.log(screen,width,'question',question);
  } else console.log(screen,width,'rows',metrics.rows);
  if (process.env.TL_SCREENSHOTS && [1366,390].includes(width)) {
    await page.screenshot({path:path.join(process.env.TL_SCREENSHOTS,screen+'-'+width+'.png')});
  }
}

async function checkRole(browser, baseURL, role) {
  const page = await browser.newPage({baseURL,viewport:{width:1366,height:768}});
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', err=>errors.push(err.name));
  const button = name=>page.getByRole('button',{name,exact:true}).first();
  await page.goto('/');
  await page.waitForFunction(()=>document.querySelector('#captcha')?.value.length===4);
  if(role==='admin' && process.env.TL_SCREENSHOTS) {
    await page.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'login-1366.png'),
      maskColor:'#e6f5f1',mask:[page.locator('#captcha'),page.getByLabel('刷新验证码')]});
  }
  await button(roleLabel[role]).click();
  await page.locator('button[type=submit]').click();
  await page.waitForURL(url=>url.pathname.startsWith('/'+role));
  for(const [route,label] of routes[role]) {
    const screen=route.split('?')[0].replaceAll('/','-');
    await page.goto('/'+role+'/'+route);
    await page.getByText(label).first().waitFor();
    if(role==='admin') await page.locator('tbody tr').first().waitFor();
    if(role==='student') await page.locator('main li').first().waitFor();
    if(screen==='analytics') {
      const distribution=page.locator('main dl').filter({hasText:'提升层'});
      await distribution.waitFor();
      assert.equal(await distribution.locator('dd').count(),3);
      assert.ok(await page.getByRole('list',{name:/共 .* 道错题/}).isVisible());
    }
    for(const [width,height] of views) await checkLayout(page,screen,width,height);
    await page.setViewportSize({width:1366,height:768});
    if(role==='admin') {
      await button('管理').click();
      await button('重置密码').click();
      await page.keyboard.press('Escape');
      await button('完成').click();
      await button('新增用户').click();
      await page.keyboard.press('Escape');
      await page.getByPlaceholder('搜索姓名或账号').fill('no-such-demo-account');
      await page.getByText('暂无匹配用户').waitFor();
      await button('重置').click();
      await button('下一页').click();
      await page.getByText('2 / 2',{exact:true}).waitFor();
    } else if(role==='student') {
      await page.getByPlaceholder('搜索作业或课程').fill('no-such-assignment');
      await page.getByText('没有匹配的作业').waitFor();
      await button('重置').click();
      await button('下一页').click();
      await button('上一页').click();
    } else if(screen==='analytics') {
      await button('优势知识点').click();
      await button('课程公告').click();
      await page.getByLabel('公告标题').fill('fixture');
      await page.keyboard.press('Escape');
      await button('课程公告').click();
      assert.equal(await page.getByLabel('公告标题').inputValue(),'fixture');
      await page.keyboard.press('Escape');
      await page.getByRole('tab',{name:'能力维度雷达图'}).click();
      await page.locator('#radar-chart canvas').waitFor();
      for(const [tab,id] of [['知识点掌握热力图','heatmap'],['班级成绩趋势','trend']]){
        await page.getByRole('tab',{name:tab}).click();
        await page.locator('#'+id+'-chart canvas').first().waitFor();
      }
      await page.getByRole('tab',{name:'学情概览'}).click();
      await button('按课程').click();
      await page.getByText('知识点掌握度').waitFor();
    } else {
      await button('下一题').click();
      await page.getByLabel('教师评语').fill('fixture');
      await button('下一人').click();
      await page.getByRole('alertdialog').getByRole('button',{name:'取消',exact:true}).click();
      assert.equal(await page.getByLabel('教师评语').inputValue(),'fixture');
      const saved=page.waitForResponse(r=>r.url().includes('grade/override'));
      await button('保存修改').click();
      assert.equal((await saved).status(),200);
      await button('下一人').click();
      await page.getByText('学生作答').first().waitFor();
      await button('退回重做').click();
      await page.keyboard.press('Escape');
      await button('上一人').click();
      await button('下一题').click();
      assert.equal(await page.getByLabel('教师评语').inputValue(),'fixture');
    }
    console.log('Interactions OK',screen);
  }
  assert.deepEqual(errors,[]);
  await page.close();
}

async function loginRole(browser,baseURL,role,errors) {
  const page=await browser.newPage({baseURL,viewport:{width:1366,height:768}});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.name));
  await page.goto('/');
  await page.waitForFunction(()=>document.querySelector('#captcha')?.value.length===4);
  await page.getByRole('button',{name:roleLabel[role],exact:true}).first().click();
  await page.locator('button[type=submit]').click();
  await page.waitForURL(url=>url.pathname.startsWith('/'+role));
  return page;
}

// Exercise navigation with a long isolated paper. Delay the draft acknowledgement
// so that a newer local edit must remain visibly unsaved.
async function checkLongPaper(student) {
  const id=991;
  const course={name:'示例课程'};
  const sample={id,course,student_id:42,title:'示例课程作业'.repeat(8),description:'',
    status:'published',start_time:'2020-01-01',end_time:'2099-01-01',answers:[],
    is_submitted:false,grades_published:false,my_score:null,total_score:150,
    questions:Array.from({length:30},(_,i)=>({
      id:900+i,content:'示例问题 '+(i+1),knowledge_point:{name:'知识点'.repeat(20)},
      question_type:i===0?'multi_choice':'single_choice',difficulty:'easy',default_score:5,
      options:{A:'longword'.repeat(14),B:'选项二',C:'选项三'},min_select:i===0?2:null,max_select:i===0?2:null,
    }))};
  const endpoint='**/api/student/assignments/submit';
  const source='**/api/student/assignments/'+id;
  await student.route(source,r=>r.fulfill({json:{success:true,data:sample}}));
  let resolveSave,submitted;
  const delay=new Promise(resolve=>{resolveSave=resolve;});
  await student.route(endpoint,async route=>{
    submitted=route.request().postDataJSON();
    if(submitted.save_only)await delay;
    await route.fulfill({json:{success:true}});
  });
  try {
    const click=name=>student.getByRole('button',{name,exact:true}).click();
    await student.setViewportSize({width:390,height:844});
    await student.goto('/student/assignments/'+id);
    const choices=student.locator('main input[type=checkbox]');
    await choices.first().check();
    await click('提交作业');
    await click('确认提交');
    await student.getByText(/第 1 题至少选择/).first().waitFor();
    assert.equal(submitted,undefined);
    const started=student.waitForRequest(r=>r.url().endsWith('/api/student/assignments/submit') && r.method()==='POST',{timeout:12000});
    await click('保存作业');
    await started;
    await choices.nth(1).check();
    resolveSave();
    await student.getByRole('button',{name:'保存作业',exact:true}).waitFor();
    assert.ok(await choices.nth(2).isDisabled());
    await student.getByRole('button',{name:/答题卡/}).click();
    await student.getByRole('button',{name:/第 30 题，未作答/}).click();
    await student.getByRole('dialog').waitFor({state:'hidden'});
    await student.waitForFunction(()=>document.getElementById('qcard-929').getBoundingClientRect().top<760);
    const save=await student.getByRole('button',{name:'保存作业',exact:true}).boundingBox();
    assert.ok(save.y>=56 && save.y+save.height<780);
    assert.ok(await student.evaluate(()=>{
      const surface=document.querySelector('.page-surface');
      return scrollY===0 && surface.scrollWidth===surface.clientWidth;
    }));
    await click('提交作业');
    await click('确认提交');
    await student.getByText(/成绩待发布/).first().waitFor();
    assert.equal(submitted.answers.length,30);
    assert.equal(submitted.answers[0].student_answer,'A,B');
  } finally {
    resolveSave();
    await student.unroute(source);
    await student.unroute(endpoint);
    await student.setViewportSize({width:1366,height:768});
  }
}

async function checkAssignments(browser,baseURL) {
  const errors=[];
  const login=role=>loginRole(browser,baseURL,role,errors);
  const [teacher,student]=await Promise.all([login('teacher'),login('student')]);
  const click=(page,name)=>page.getByRole('button',{name,exact:true}).first().click();
  const post=(page,path,method='POST')=>page.waitForResponse(r=>r.url().endsWith(path)&&r.request().method()===method);
  async function measure(page,screen) {
    for (const [width,height] of views) await checkLayout(page,screen,width,height);
    await page.setViewportSize({width:1366,height:768});
  }
  await teacher.goto('/teacher/assignments');
  await teacher.locator('main section li').first().waitFor();
  await measure(teacher,'teacher-assignments');
  await click(teacher,'学生');
  await teacher.locator('main a[href^="/teacher/students/"]').first().waitFor();
  await click(teacher,'收起');
  await teacher.getByPlaceholder('搜索作业或课程').fill('no-match');
  await teacher.getByText('没有匹配的作业').waitFor();
  await click(teacher,'重置');
  await checkLongPaper(student);
  const title='浏览器回归作业';
  const work='/api/student/assignments/submit';
  await teacher.goto('/teacher/assignments/new?course_id=1&auto_ai=1&ai_kp_id=1');
  await teacher.getByText('AI 智能出题',{exact:true}).waitFor();
  const generate='**/api/ai/generate-questions';
  await teacher.route(generate,route=>route.fulfill({status:503,json:{success:false,error:'模拟出题不可用'}}));
  await click(teacher,'生成题目');
  await teacher.getByText('模拟出题不可用').waitFor();
  await teacher.unroute(generate);
  await click(teacher,'随机组卷');
  await click(teacher,'随机抽取');
  await teacher.getByRole('button',{name:'移除第1题',exact:true}).waitFor();
  await teacher.goto('/teacher/assignments/new?course_id=1');
  const choices=teacher.locator('main label').filter({hasText:'单选题'}).locator('input[type=checkbox]');
  await choices.first().check();
  await choices.nth(1).check();
  await click(teacher,'上移第2题');
  await measure(teacher,'teacher-new');
  const first=await choices.first().boundingBox();
  assert.ok(first.y<320,'First choice should be visible without scrolling');
  await click(teacher,'移除第2题');
  await click(teacher,'下一步，设置作业');
  await teacher.getByPlaceholder(/例如.*作业/).fill(title);
  const dates=teacher.locator('input[type=datetime-local]');
  const date=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,16);
  await dates.first().fill(date(-1));
  await dates.last().fill(date(-2));
  await teacher.getByText('截止时间须晚于开始时间').waitFor();
  await dates.last().fill(date(2));
  await click(teacher,'下一步：预览发布');
  await teacher.getByText('100 分',{exact:true}).waitFor();
  const created=post(teacher,'/api/teacher/assignments');
  await click(teacher,'确认发布作业');
  const assignment=(await (await created).json()).data;
  const id=assignment.id;
  assert.equal(assignment.question_ids.length,1);
  assert.equal(assignment.question_scores[assignment.question_ids[0]],100);
  const teacherPath='/teacher/assignments/'+id;
  const studentPath='/student/assignments/'+id;
  const detail=async page=>(await (await page.request.get('/api'+studentPath)).json()).data;
  const questions=await teacher.request.get('/api'+teacherPath+'/questions');
  const question=(await questions.json()).data.questions[0];
  console.log('Assignment created',id);
  await student.goto(studentPath);
  await student.getByText('100分',{exact:true}).first().waitFor();
  const radio=student.locator('main input[type=radio]').nth(question.answer==='A'?1:0);
  await measure(student,'student-answer');
  assert.equal(await student.getByRole('tab',{name:'批改结果'}).count(),0);
  await student.setViewportSize({width:390,height:844});
  const mobileSave=await student.getByRole('button',{name:'保存作业'}).boundingBox();
  assert.ok(mobileSave && mobileSave.y>56 && mobileSave.y+mobileSave.height<780);
  await student.getByRole('button',{name:/答题卡/}).click();
  const sheet=student.getByRole('dialog',{name:'答题卡'});
  await sheet.getByRole('button',{name:/第 1 题，未作答/}).click();
  await sheet.waitFor({state:'hidden'});
  await student.setViewportSize({width:1366,height:768});
  const save=await student.getByRole('button',{name:'保存作业'}).boundingBox();
  assert.ok(save.y+save.height<768,'Save action outside first viewport');
  await radio.check();
  const draft=post(student,work);
  await click(student,'保存作业');
  assert.equal((await draft).status(),200);
  await student.getByRole('button',{name:'已保存',exact:true}).waitFor();
  await student.locator('main input[type=radio]').nth(question.answer==='A'?0:1).check();
  await student.getByRole('button',{name:'保存作业',exact:true}).waitFor();
  await radio.check();
  await student.reload();
  await radio.waitFor();
  assert.ok(await radio.isChecked());
  await click(student,'提交作业');
  await student.keyboard.press('Escape');
  await click(student,'提交作业');
  const submit=post(student,work);
  await click(student,'确认提交');
  assert.equal((await submit).status(),200);
  assert.equal((await detail(student)).my_score,null);
  const mistakes=async page=>(await (await page.request.get('/api/student/errors')).json()).data.filter(e=>e.assignment_id===id);
  assert.equal((await mistakes(student)).length,0);
  console.log('Draft restored, submitted and protected before release');
  await student.getByText('提交成功，教师复核并公布后可查看成绩').first().waitFor();
  const deadline=Date.now()+12000;
  while(Date.now()<deadline){
    const status=await (await teacher.request.get('/api'+teacherPath+'/questions')).json();
    if(status.data?.stats?.graded_count)break;
    await teacher.waitForTimeout(250);
  }
  assert.equal((await detail(student)).my_score,null);
  await teacher.goto(teacherPath);
  await teacher.getByText('0 / 100',{exact:true}).first().waitFor();
  await measure(teacher,'teacher-detail');
  const csv=await teacher.request.post('/api'+teacherPath+'/export');
  assert.ok(csv.ok() && (await csv.text()).includes('题1(100分)'));
  await click(teacher,'发布成绩');
  const published=post(teacher,'/api'+teacherPath+'/publish-grades');
  await click(teacher,'确认发布');
  assert.equal((await published).status(),200);
  await student.close();
  const returning=await login('student');
  await returning.goto(studentPath);
  await returning.getByRole('tab',{name:'批改结果'}).click();
  assert.equal((await detail(returning)).my_score,0);
  await click(returning,'只看失分题');
  await click(returning,'查看第 1 题');
  await returning.getByText('判分依据',{exact:true}).first().waitFor();
  assert.equal(await returning.getByText('评分细则',{exact:true}).count(),0);
  await returning.getByRole('tab',{name:'解析'}).click();
  await returning.getByText('参考答案',{exact:true}).first().waitFor();
  assert.equal((await mistakes(returning)).length,1);
  await returning.goto('/student/errors');
  const card=returning.locator('main [data-slot=card]').filter({hasText:title}).first();
  await card.waitFor();
  await measure(returning,'student-errors');
  await click(returning,'自测模式');
  assert.equal(await card.getByText('正确答案',{exact:true}).count(),0);
  await click(returning,'退出自测');
  await returning.route('**/api/ai/analyze-error',route=>route.fulfill({status:503,json:{success:false}}),{times:1});
  await card.getByRole('button',{name:'AI 深度解析'}).click();
  await returning.getByText('未能生成解析，请稍后重试').waitFor();
  const master=card.getByRole('button',{name:'标记掌握'});
  await returning.route('**/api/student/errors',route=>route.fulfill({status:503,json:{success:false,error:'稍后再试'}}),{times:1});
  await master.click();
  await returning.getByText('稍后再试',{exact:true}).waitFor();
  assert.ok(await master.isVisible());
  const updated=post(returning,'/api/student/errors','PATCH');
  await master.click();
  assert.equal((await updated).status(),200);
  await returning.reload();
  await returning.getByRole('tab',{name:/已掌握/}).click();
  await card.waitFor();
  assert.equal((await mistakes(returning))[0].review_status,'mastered');
  console.log('Published, signed back in, archived a mistake after a simulated failure');
  await teacher.goto(teacherPath+'/peer-review');
  await teacher.getByLabel('开启互评').waitFor();
  await measure(teacher,'teacher-peer-review');
  await teacher.getByLabel('开启互评').check();
  const saving=post(teacher,'/api'+teacherPath+'/peer-review','PUT');
  await click(teacher,'保存配置');
  assert.equal((await saving).status(),200);
  await teacher.reload();
  await teacher.getByText(/互评已开启/).first().waitFor();
  await teacher.goto(teacherPath+'/monitor');
  await teacher.getByLabel('只看待复核').waitFor();
  await measure(teacher,'teacher-monitor');
  await teacher.getByLabel('只看待复核').check();
  await teacher.getByPlaceholder('搜索学生姓名').fill('no-match');
  await teacher.getByText('没有符合条件的学生').waitFor();
  await returning.goto('/student/overview');
  await returning.locator('main canvas').first().waitFor();
  await measure(returning,'student-overview');
  await returning.getByRole('combobox',{name:'查看课程'}).click();
  await returning.getByRole('option').nth(1).click();
  await returning.getByText('已完成作业',{exact:true}).first().waitFor();
  for(const tab of ['能力画像','学习行为','作业表现','能力画像','作业表现']){
    await click(returning,tab);
    await returning.locator('main canvas').first().waitFor();
  }
  await returning.setViewportSize({width:390,height:844});
  const profileNav=returning.getByRole('navigation',{name:'综合学情'});
  assert.equal(await profileNav.getByRole('button').count(),8);
  assert.ok(await profileNav.evaluate(node=>node.scrollWidth<=node.clientWidth));
  for(const tab of ['考试表现','稳定性','成长时间线','基础与课程','作业表现']){
    await click(returning,tab);
    assert.equal(await profileNav.getByRole('button',{name:tab}).getAttribute('aria-pressed'),'true');
  }
  await returning.setViewportSize({width:1366,height:768});
  await returning.goto('/student/peer-review');
  await returning.locator('main [data-slot=card]').first().waitFor();
  await measure(returning,'student-peer-review');
  // Assignment 3 has completed written submissions in the private demo course.
  const peerEndpoint='/api/teacher/assignments/3/peer-review';
  const enabled=await teacher.request.put(peerEndpoint,{data:{enabled:true,count:10,reveal_name:false}});
  assert.ok(enabled.ok());
  await returning.reload();
  await returning.getByLabel('互评分',{exact:true}).first().waitFor();
  const pending=await returning.getByLabel('互评分',{exact:true}).count();
  assert.ok(pending>0);
  await returning.getByLabel('互评分',{exact:true}).first().fill('1');
  const reviewed=post(returning,'/api/student/peer-review');
  await click(returning,'提交互评');
  assert.equal((await reviewed).status(),200);
  await returning.waitForFunction(previous=>document.querySelectorAll('main input[aria-label="互评分"]').length<previous &&
    document.querySelector('main [data-slot=card]'),pending);
  const peerRows=(await (await teacher.request.get(peerEndpoint)).json()).data.reviews;
  assert.ok(peerRows.length>0);
  assert.deepEqual(errors,[]);
  await Promise.all([teacher.close(),returning.close()]);
  console.log('Monitoring, peer configuration, course metrics and charts OK');
}

// Let the OS choose a usable loopback port, including on hosts with reserved port ranges.
async function localPort() {
  const probe=createServer();
  probe.listen(0,'127.0.0.1');
  await once(probe,'listening');
  const {port}=probe.address();
  const closed=once(probe,'close');
  probe.close();
  await closed;
  return String(port);
}

async function smoke(suite,prepare) {
  assert.ok(fs.existsSync('.next/BUILD_ID'),'Run pnpm build first');
  const root=path.resolve('data/cache');
  fs.mkdirSync(root,{recursive:true});
  const dir=fs.mkdtempSync(path.join(root,'desktop-'));
  const env={...process.env, NODE_ENV:'production',TL_HOST:'127.0.0.1',
    DATABASE_PATH:path.join(dir,'test.db'),TRACINGLIGHT_BACKUP_DIR:path.join(dir,'backups'),TRACINGLIGHT_SQLITE_DRIVER:'sqljs',
    JWT_SECRET:randomBytes(32).toString('hex'), COOKIE_SECURE:'false',
    TL_ENABLE_DEMO_LOGIN:process.env.TL_ENABLE_DEMO_LOGIN??'true',
    AI_PROVIDER:'legacy',DEEPSEEK_API_KEY:'',ZHIPU_API_KEY:'',AI_EXECUTION_MODE:'direct',TL_EMBEDDING_MODE:'off'};
  let server,browser;
  try {
    // Recovery drills boot the previous private server's verified snapshot in a new directory.
    if (Buffer.isBuffer(prepare)) {
      fs.writeFileSync(env.DATABASE_PATH, prepare, { flag:'wx', mode:0o600 });
    } else {
      const seedArgs=env.TL_SMOKE_SCENARIOS==='1'?['--scenarios','--output',env.DATABASE_PATH]:[];
      execFileSync(process.execPath,['--import','tsx','src/storage/database/seed.ts',...seedArgs],{env,stdio:'pipe'});
      if (prepare) await prepare(env.DATABASE_PATH);
    }
    env.PORT=await localPort();
    const baseURL='http://127.0.0.1:'+env.PORT;
    server=spawn(process.execPath,['--import','tsx','src/server.ts'],{env,windowsHide:true,stdio:['ignore','pipe','ignore']});
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Startup timeout')),30000);
      server.on('error',reject);
      server.once('exit',()=>{clearTimeout(timer);reject(new Error('Server exited'));});
      server.stdout.on('data',chunk=>{
        if(String(chunk).includes('Listening on '+baseURL+'/')){clearTimeout(timer);resolve();}
      });
    });
    browser=await chromium.launch({channel:'chrome',headless:true});
    if(suite) return await suite({browser,baseURL,checkLayout,loginRole,views,backupDir:env.TRACINGLIGHT_BACKUP_DIR});
    for (const role of Object.keys(routes)) await checkRole(browser,baseURL,role);
    await checkAssignments(browser,baseURL);
  } finally {
    await browser?.close();
    if(server?.pid && server.exitCode===null && !server.signalCode) {
      const stopped=once(server,'exit');
      server.kill();
      await stopped;
    }
    if(path.dirname(dir)===root && path.basename(dir).startsWith('desktop-'))fs.rmSync(dir,{recursive:true,force:true});
  }
}
module.exports={smoke};
if(require.main===module) smoke().catch(err=>{console.error(err.name,err.stack?.split('\n').find(line=>line.includes('desktop-smoke.cjs')));process.exitCode=1;});
