// Build first. Only the private desktop smoke seed is changed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {smoke} = require('./desktop-smoke.cjs');

async function prepare(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(file));
  try {
    db.run(`INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,start_time,end_time,status,review_mode)
      VALUES (870,1,1,'Python 练习：循环与分支','[1]','2020-01-01','2021-01-01','closed','auto'),
        (871,1,1,'Python 作业：函数与参数','[1]','2020-01-01','2021-01-01','closed','teacher_review'),
        (872,1,2,'验收其他教师','[1]','2020-01-01','2021-01-01','closed','auto'),
        (873,1,1,'验收草稿','[1]','2020-01-01','2021-01-01','draft','auto');
      INSERT INTO answer(assignment_id,student_id,question_id,is_submitted,student_answer,submitted_at)
        VALUES(870,3,1,1,'A','2020-01-02'),(870,14,1,1,'A','2020-01-02'),
        (871,3,1,1,'A','2020-01-02'),(872,3,1,1,'A','2020-01-02'),(873,3,1,1,'A','2020-01-02');
      INSERT INTO grading_task(assignment_id,student_id,answer_id,question_id,knowledge_point_id,full_score,total_score,question_type,status)
        SELECT 871,3,id,1,1,10,0,'single_choice','completed' FROM answer WHERE assignment_id=871;`);
    fs.writeFileSync(file,db.export());
  } finally { db.close(); }
}

let stage = 'login';
smoke(async ({browser,baseURL,loginRole}) => {
  const errors = [];
  const page = await loginRole(browser,baseURL,'teacher',errors);
  const list = page.getByRole('list',{name:'待处理作业'});
  const row = title => list.locator('li').filter({hasText:title});
  const toggle = () => page.locator('details summary').filter({hasText:'教学待办'}).click();
  await page.waitForURL('**/teacher/analytics');
  stage = 'scope and roster';
  const api = '/api/teacher/analytics?course_id=';
  assert.equal((await page.request.get(api+3)).status(),403);
  const inbox = async id => (await (await page.request.get(api+id)).json()).data.inbox;
  const items = (await inbox(1)).filter(t => t.id >= 870);
  assert.deepEqual(items.map(t=>[t.id,t.action,t.count,t.studentId]),[[870,'grade',1,3],[871,'review',1,3]]);
  assert.equal((await inbox(2)).some(t=>t.id>=870),false);
  const directory=await (await page.request.get('/api/teacher/courses?view=directory')).json();
  assert.ok(directory.success && directory.data.length);
  assert.equal(directory.data.some(c=>c.id===3),false);
  for(const course of directory.data) {
    const pending=(await inbox(course.id)).filter(t=>t.action==='grade').reduce((n,t)=>n+t.count,0);
    assert.equal(course.pending,pending);
    assert.ok(course.students>=0 && course.className);
  }
  stage='course card, signup and return path';
  await page.goto('/teacher/courses');
  const cards=page.getByRole('list',{name:'我教的课'});
  await cards.locator('#course-1').waitFor();
  await page.getByRole('button',{name:/有待批/}).click();
  await page.getByPlaceholder('搜索课程、班级或学期').fill('Python');
  await cards.locator('#course-1').getByText(/份待批改/).waitFor();
  await cards.locator('#course-1').click();
  await page.getByRole('button',{name:'发起签到',exact:true}).waitFor();
  await page.getByRole('link',{name:'返回我的课程'}).click();
  await cards.locator('#course-1').waitFor();
  assert.equal(await page.getByPlaceholder('搜索课程、班级或学期').inputValue(),'Python');
  assert.equal(await page.getByRole('button',{name:/有待批/}).getAttribute('aria-pressed'),'true');
  stage='next assignment action';
  await page.goto('/teacher/assignments?course_id=1');
  const grading=page.locator('main section').filter({has:page.getByRole('heading',{name:'待批改',exact:true})});
  await grading.locator('a[href="/teacher/assignments/870/grade?studentId=3"]').waitFor();
  const publish=page.locator('main section').filter({has:page.getByRole('heading',{name:'待公布',exact:true})});
  await publish.locator('li').filter({hasText:'Python 作业：函数与参数'}).getByRole('link',{name:'核对并公布'}).waitFor();
  stage = 'responsive inbox';
  await page.goto('/teacher/analytics?course_id=1');
  await list.waitFor();
  await toggle();
  await list.waitFor({state:'hidden'});
  await toggle();
  await row('Python 练习：循环与分支').getByText(/1 份待批改/).waitFor();
  for (const [width,height] of [[1366,768],[390,844],[320,640]]) {
    await page.setViewportSize({width,height});
    assert.ok(await list.evaluate(el=>el.scrollWidth<=el.clientWidth));
    if (process.env.TL_SCREENSHOTS) await page.screenshot({
      path:path.join(process.env.TL_SCREENSHOTS,'teacher-inbox-'+width+'.png'),animations:'disabled',
    });
  }
  stage = 'review entry';
  await row('Python 练习：循环与分支').getByRole('link',{name:'去批改'}).click();
  await page.waitForURL('**/teacher/assignments/870/grade?studentId=3');
  await page.getByText('学生作答',{exact:true}).first().waitFor();
  stage = 'retry and publish';
  await page.route('**/api/teacher/analytics?*',r=>r.fulfill({status:503,json:{error:'模拟失败'}}),{times:1});
  await page.goto('/teacher/analytics?course_id=1');
  await page.getByText('学情加载失败').waitFor();
  await page.getByRole('button',{name:'重试'}).click();
  await list.waitFor();
  await row('Python 作业：函数与参数').getByRole('link',{name:'核对并公布'}).click();
  await page.waitForURL('**/teacher/assignments/871');
  await page.getByRole('button',{name:'发布成绩',exact:true}).click();
  await page.getByRole('button',{name:'确认发布',exact:true}).click();
  await page.getByText('成绩已发布',{exact:true}).waitFor();
  assert.equal((await inbox(1)).some(t=>t.id===871),false);
  assert.deepEqual(errors,[]);
  console.log('Scoped inbox, roster, responsive UI, grading entry, retry and publication OK');
},prepare).catch(error=>{
  console.error(stage,error.name,error.stack?.split('\n').find(line=>line.includes('inbox-smoke.cjs')));
  process.exitCode=1;
});
