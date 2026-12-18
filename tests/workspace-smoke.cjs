// Run after pnpm build. All browser state and data belong to the isolated smoke harness.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { smoke } = require('./desktop-smoke.cjs');

let stage = 'login';

async function prepare(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(file));
  try {
    db.run(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x < 13)
      INSERT INTO notification(user_id,type,title) SELECT 1,'system','分页通知 '||x FROM n;
      INSERT INTO announcement(id,teacher_id,course_id,title,content,is_pinned)
      VALUES(712,1,1,'本班公告','课程内容',1);`);
    fs.writeFileSync(file, db.export());
  } finally {
    db.close();
  }
}

async function capture(page, id) {
  if (!process.env.TL_SCREENSHOTS) return;
  const file = 'w1-' + id + '-' + page.viewportSize().width + '.png';
  await page.screenshot({ path: path.join(process.env.TL_SCREENSHOTS, file), animations: 'disabled' });
}

async function inside(locator) {
  await locator.waitFor();
  await locator.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
  assert.ok(await locator.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
  }), 'control outside viewport');
}

async function suite({ browser, baseURL, loginRole }) {
  const errors = [];
  for (const [role, route] of [['teacher','/teacher/analytics'], ['admin','/admin'], ['student','/student/learn']]) {
    stage = role + ' navigation';
    const page = await loginRole(browser, baseURL, role, errors);
    await page.goto(route);
    await page.setViewportSize({ width: 390, height: 844 });
    const button = name => page.getByRole('button', { name, exact: true }).first();
    const bell = button('消息中心');
    const panel = page.getByRole('dialog');
    const escape = async trigger => {
      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'detached' });
      assert.ok(await trigger.evaluate(el => el === document.activeElement));
    };
    await page.locator('nav[aria-label="快捷导航"] a[aria-current=page]').waitFor();
    assert.equal(await page.locator('nav:visible a[aria-current=page]').getAttribute('href'), route);
    if (role !== 'student') {
      await bell.click();
      await inside(panel);
      if (role === 'teacher') {
        stage = 'teacher inbox paging';
        await panel.getByText('分页通知 13', {exact:true}).waitFor();
        await panel.getByRole('button', {name:'下一页'}).click();
        await panel.getByText('分页通知 1', {exact:true}).waitFor();
        await panel.getByRole('button', {name:'上一页'}).click();
        await panel.getByText('分页通知 13', {exact:true}).waitFor();
      }
      await escape(bell);
      await page.close();
      continue;
    }
    await page.getByRole('heading',{name:/^今日待办/}).first().waitFor();
    await bell.locator('span').waitFor();
    await capture(page,'home');
    stage = 'eye care';
    const eye = button('护眼模式');
    await eye.click();
    await inside(panel);
    await capture(page,'eye');
    await panel.getByRole('switch').click();
    await panel.getByRole('slider').press('End');
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--eye-warm') === '100');
    await escape(eye);
    await page.reload();
    await page.locator('html.eye-care').waitFor();
    await eye.click();
    await panel.getByRole('switch').click();
    await escape(eye);
    stage = 'announcement error and retry';
    const unavailable = route => route.fulfill({ status: 503, json: { error: '模拟服务不可用' } });
    await page.route('**/api/student/announcements*', unavailable, { times: 1 });
    await bell.click();
    await panel.getByText('欢迎使用溯光', {exact:true}).waitFor();
    const {data} = await (await page.request.get('/api/notifications')).json();
    const welcome = data.find(item => item.title === '欢迎使用溯光');
    const stamp = new Date(welcome.time.replace(' ', 'T') + 'Z');
    const localTime = [stamp.getHours(), stamp.getMinutes()].map(n => String(n).padStart(2,'0')).join(':');
    assert.ok((await panel.getByRole('button', {name:/欢迎使用溯光/}).innerText()).includes(localTime));
    await capture(page,'bell');
    await button('公告').click();
    await panel.getByText('公告加载失败').waitFor();
    assert.equal(await panel.getByText('暂无公告').count(), 0);
    await capture(page,'error');
    const retry = page.waitForResponse(r => r.url().includes('/api/student/announcements') && r.ok());
    await button('重试').click();
    await retry;
    await panel.getByText('公告加载失败').waitFor({state:'hidden'});
    await panel.getByRole('link', {name:/本班公告/}).click();
    await page.waitForURL(url => url.searchParams.get('aid') === '712');
    await page.locator('#announcement-712').getByText('课程内容').waitFor();
    stage = 'compact panels';
    await page.goto('/student/errors');
    await bell.click();
    await panel.getByText('欢迎使用溯光', {exact:true}).waitFor();
    for (const [width,height] of [[683,384],[320,568],[1280,720],[1366,768],[1440,900]]) {
      await page.setViewportSize({width,height});
      stage = 'compact panels ' + width;
      await capture(page,'bell');
      await inside(panel);
      await inside(panel.getByText('查看全部通知'));
    }
    await page.setViewportSize({width:390,height:844});
    await panel.getByText('查看全部通知').click();
    await page.waitForURL('**/student/notifications');
    stage = 'old session isolation';
    await page.evaluate(() => localStorage.setItem('tracinglight_notifications', JSON.stringify([
      { id:1999999999999, title:'隔离检查', message:'模拟旧会话', type:'system', read:false, time:'' },
    ])));
    await page.route('**/api/notifications*', unavailable);
    await page.reload();
    await page.getByText('通知加载失败').waitFor();
    assert.equal(await page.getByText('隔离检查').count(), 0);
    await capture(page,'list');
    await page.unroute('**/api/notifications*', unavailable);
    await button('重试').click();
    await page.getByText('欢迎使用溯光', {exact:true}).waitFor();
    assert.equal(await page.getByText('隔离检查').count(), 0);
    stage = 'read acknowledgement';
    await page.route('**/api/notifications*', route =>
      route.request().method() === 'POST' ? unavailable(route) : route.continue());
    const mark = button('全部已读');
    await mark.click();
    await page.getByText('未能确认已读状态，请重试').waitFor();
    assert.ok(await mark.isVisible());
    await page.unroute('**/api/notifications*');
    await mark.click();
    await page.getByText('欢迎使用溯光', {exact:true}).waitFor();
    await mark.waitFor({state:'hidden'});
    await page.reload();
    await page.getByText('欢迎使用溯光', {exact:true}).waitFor();
    assert.equal(await mark.count(), 0);
    assert.equal(await bell.locator('span').count(), 0);
    stage = 'another tab signs out';
    const [tab] = await Promise.all([
      page.waitForEvent('popup'),
      page.evaluate(() => { window.open('/student/notifications', '_blank'); }),
    ]);
    tab.setDefaultTimeout(12000);
    await tab.setViewportSize({width:390,height:844});
    await tab.getByRole('button', { name:'学生端导航' }).click();
    await tab.getByRole('dialog').getByRole('button', { name:'退出登录' }).click();
    await page.waitForURL(url => url.pathname === '/');
    await tab.close();
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('Role navigation, panel bounds, keyboard, retry, account isolation and read persistence OK');
}

smoke(suite, prepare).catch(error => {
  console.error(stage, error.name, error.stack?.split('\n').find(line => line.includes('workspace-smoke.cjs')));
  process.exitCode = 1;
});
