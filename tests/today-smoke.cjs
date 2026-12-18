// Production build with temporary demo data, real attendance and an isolated exam.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { smoke } = require('./desktop-smoke.cjs');

async function prepare(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(file));
  try {
    db.run("UPDATE exam SET status='active', start_at=?, end_at=? WHERE id=1", [
      new Date(Date.now() - 60000).toISOString(), new Date(Date.now() + 3600000).toISOString(),
    ]);
    db.run("UPDATE answer SET returned=1 WHERE student_id=3 AND assignment_id=1");
    db.run("UPDATE assignment SET grades_published=0 WHERE id=1");
    db.run(`INSERT INTO course(id,name,teacher_id,class_id) VALUES (9901,'外班课程',1,2);
      INSERT INTO knowledge_point(id,course_id,name) VALUES (9901,9901,'外班知识点');
      INSERT INTO knowledge_mastery_log(student_id,knowledge_point_id,mastery_rate) VALUES (3,9901,40);
      INSERT INTO error_book(id,student_id,knowledge_point_id,next_review_at,content)
        VALUES (9901,3,9901,'2020-01-01','外班复习题'),(9902,3,1,'2020-01-01','Python 中字符串和整数有什么区别？');`);
    fs.writeFileSync(file, db.export());
  } finally { db.close(); }
}

let stage = 'login';
smoke(async ({browser, baseURL, loginRole}) => {
  const errors = [];
  const teacher = await loginRole(browser,baseURL,'teacher',errors);
  assert.equal((await teacher.request.get('/api/student/today')).status(),401);
  const opened = await teacher.request.post('/api/attendance', {
    data:{action:'start',courseId:1,minutes:10,coded:false},
  });
  assert.equal(opened.status(),200);
  const sessionId = (await opened.json()).id;
  const page = await loginRole(browser,baseURL,'student',errors);
  await page.waitForURL('**/student/learn');
  const tasks = page.getByRole('region',{name:'今日待办'});
  const list = tasks.locator('li a');
  stage = 'greeting, progress and shortcuts';
  await page.locator('main > header time').waitFor();
  const banner = page.getByRole('region',{name:'学习进度'});
  const progress = banner.getByRole('progressbar');
  await progress.waitFor();
  const materials = (await (await page.request.get('/api/student/materials')).json()).data;
  const unique = [...new Map(materials.map(m=>[m.id,m])).values()];
  const done = unique.filter(m=>m.behavior?.is_completed).length;
  assert.equal(await progress.getAttribute('aria-valuenow'),String(Math.round(done/unique.length*100)));
  await page.locator('main img[src*=study-banner]').evaluate(img=>img.decode());
  const shortcuts=page.getByRole('navigation',{name:'学习快捷入口'}).locator('a');
  assert.deepEqual(await shortcuts.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href'))),
    ['/student/assignments','/student/errors','#materials','/student/exams']);
  stage = 'priority order and feedback';
  await tasks.getByText('去签到').waitFor();
  await tasks.getByText('考前检查').waitFor();
  await tasks.getByText('去重做').waitFor();
  assert.deepEqual((await list.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href')))).slice(0,3),
    ['/student/attendance','/student/exams/1','/student/assignments/1?redo=true']);
  const feedback = page.getByRole('region',{name:'学习反馈'});
  assert.equal(await feedback.locator('a[href="/student/assignments/1"]').count(),0);
  assert.equal(await feedback.getByRole('link',{name:'学习路径'}).getAttribute('href'),'/student/knowledge-graph?view=path');
  assert.equal(await feedback.getByRole('link',{name:'我的学情'}).getAttribute('href'),'/student/overview');
  await page.getByPlaceholder('搜索材料标题或课程').waitFor();
  for (const [width,height] of [[1366,768],[1440,900],[1280,720],[390,844],[320,640]]) {
    stage = 'layout ' + width;
    await page.setViewportSize({width,height});
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    assert.equal(await page.locator('.page-surface').evaluate(el=>el.scrollWidth - el.clientWidth),0);
    if (width < 768) {
      await page.getByRole('navigation',{name:'快捷导航'}).locator('a[aria-current=page][href="/student/learn"]').waitFor();
      assert.ok(await list.evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().height>=44)));
    }
    if (process.env.TL_SCREENSHOTS) {
      await page.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'today-'+width+'.png'),animations:'disabled'});
    }
  }
  stage = 'local retry';
  await page.route('**/api/student/materials',route=>route.fulfill({status:503,json:{error:'模拟失败'}}),{times:1});
  await page.reload();
  await tasks.getByText('去签到').waitFor();
  const failure = page.getByRole('alert').filter({hasText:'材料加载失败'});
  await failure.getByRole('button',{name:'重试'}).click();
  await page.getByPlaceholder('搜索材料标题或课程').waitFor();
  stage = 'signed session leaves priority list';
  assert.equal((await page.request.post('/api/attendance',{data:{action:'sign',sessionId}})).status(),200);
  await page.reload();
  await tasks.getByText('考前检查').waitFor();
  await tasks.getByText('正在更新待办…').waitFor({state:'hidden'});
  assert.equal(await tasks.getByText('去签到').count(),0);
  stage = 'class scope and review update';
  const readDay = async () => (await (await page.request.get('/api/student/today')).json()).data;
  const day = await readDay();
  assert.ok(!day.weakPractice.some(row=>row.knowledgePointId===9901));
  assert.ok(!day.dueReviews.some(row=>row.id===9901));
  assert.ok(day.dueReviews.some(row=>row.id===9902));
  const review = id => page.request.post('/api/student/today',{data:{error_book_id:id,outcome:'too_easy'}});
  assert.equal((await review(9901)).status(),404);
  assert.equal((await review(9902)).status(),200);
  assert.ok(!(await readDay()).dueReviews.some(row=>row.id===9902));
  await tasks.getByText('考前检查').click();
  await page.waitForURL('**/student/exams/1');
  await page.getByRole('button',{name:'返回考试列表'}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Student landing, priority order, publication guard, 5 layouts, material retry and attendance refresh OK');
},prepare).catch(error=>{
  console.error(stage,error.name,error.stack?.split('\n').find(line=>line.includes('today-smoke.cjs')));
  process.exitCode=1;
});
