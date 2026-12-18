// Private seed only. No live teacher or student sessions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {smoke}=require('./desktop-smoke.cjs');

async function prepare(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(file));
  try {
    db.run(`INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,question_scores,total_score,start_time,end_time,status)
      VALUES(910,1,1,'Python 练习：变量与数据类型','[1]','{"1":10}',10,'2020-01-01','2099-01-01','published');
      INSERT INTO answer(assignment_id,student_id,question_id,is_submitted,submitted_at)
      VALUES(910,4,1,1,'2026-01-01');`);
    fs.writeFileSync(file,db.export());
  } finally { db.close(); }
}

let stage='login';
smoke(async ({browser,baseURL,loginRole})=>{
  const errors=[];
  const [teacher,student]=await Promise.all(['teacher','student'].map(role=>loginRole(browser,baseURL,role,errors)));
  const button=name=>teacher.getByRole('button',{name,exact:true}).first();
  const modal=teacher.getByRole('dialog');
  async function screenshot(key) {
    if (process.env.TL_SCREENSHOTS) {
      await teacher.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'work-'+key+'.png'),animations:'disabled'});
    }
    assert.ok(await modal.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
  }
  const target='/teacher/assignments/910';
  await teacher.goto(target);
  stage='reminder';
  await teacher.setViewportSize({width:390,height:844});
  await button('催交未交学生').click();
  await modal.getByText(/提醒 9 人/).waitFor();
  await screenshot('reminder-390');
  await button('发送提醒').click();
  await modal.waitFor({state:'hidden'});
  await teacher.reload();
  await button('催交未交学生').click();
  await modal.getByText(/提醒 0 人/).waitFor();
  assert.ok(await button('发送提醒').isDisabled());
  await button('取消').click();
  await student.goto('/student/notifications');
  await student.getByText('作业催交',{exact:true}).first().click();
  await student.waitForURL('**/student/assignments/910');

  stage='course mapping';
  await button('复制作业').click();
  await modal.getByRole('combobox',{name:'目标课程'}).click();
  await teacher.getByRole('option',{name:/数据结构与算法/}).click();
  assert.ok(await button('保存为草稿').isDisabled());
  await modal.getByRole('combobox',{name:/对应知识点/}).click();
  await teacher.getByRole('option').first().click();
  await modal.getByLabel('作业名称').fill('数据结构练习：基础类型');
  await screenshot('copy-390');
  await teacher.setViewportSize({width:1366,height:768});
  await screenshot('copy-1366');
  stage='draft';
  await button('保存为草稿').click();
  await teacher.waitForURL(url=>url.pathname!==target && /^\/teacher\/assignments\/\d+$/.test(url.pathname));
  const draftId = new URL(teacher.url()).pathname.split('/').pop();
  const details=()=>student.request.get('/api/student/assignments/'+draftId);
  await button('发布草稿').waitFor();
  assert.equal((await details()).status(),404);
  assert.equal(await button('发布成绩').count(),0);
  await teacher.reload();
  stage='release';
  await button('发布草稿').click();
  await modal.getByLabel('开始时间').fill('2026-01-01T14:00');
  await modal.getByLabel('截止时间').fill('2099-01-01T14:00');
  await screenshot('schedule-1366');
  await button('确认发布作业').click();
  await button('催交未交学生').waitFor();
  assert.equal((await details()).status(),200);
  assert.deepEqual(errors,[]);
  console.log('Reminder, cooldown, notification link, target mapping and explicit draft release passed');
},prepare).catch(error=>{
  console.error(stage,error.name,error.stack?.split('\n').find(line=>line.includes('assignment-ops-smoke.cjs')));
  process.exitCode=1;
});
