// Run after pnpm build. Uses the private demo server and isolated browser contexts.
const assert = require('node:assert/strict');
const { chromium, firefox, webkit } = require('playwright');
const { smoke } = require('./desktop-smoke.cjs');

async function testBrowser({loginRole, baseURL}, browser, label) {
  const errors = [];
  for (const [role, route, ready] of [
    ['teacher', '/teacher/analytics', 'text=知识点掌握度'],
    ['admin', '/admin/users', 'main tbody tr'],
    ['student', '/student/learn', 'text=今日待办'],
  ]) {
    console.log(label, browser.version(), role);
    const page = await loginRole(browser, baseURL, role, errors);
    try {
      if (role === 'admin') await page.locator('aside nav a[href="/admin/users"]').click();
      await page.waitForURL('**' + route);
      await page.locator(ready).first().waitFor();
      const active = page.locator('aside nav a[aria-current=page]');
      assert.equal(await active.getAttribute('href'), route);
      await page.setViewportSize({width:390, height:844});
      const menu = page.getByRole('navigation', {name:'快捷导航'});
      await menu.waitFor();
      assert.equal(await menu.locator('[aria-current=page]').getAttribute('href'), route);
      const trigger = page.getByRole('button', {name:'消息中心', exact:true});
      await trigger.click();
      const panel = page.getByRole('dialog', {name:'消息中心'});
      await panel.waitFor();
      await page.keyboard.press('Escape');
      await panel.waitFor({state:'detached'});
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '消息中心');
      if (role !== 'student') continue;
      await page.getByRole('button', {name:'学生端导航'}).click();
      await page.getByRole('dialog').locator('a[href="/student/exams"]').click();
      await page.locator('main a[href="/student/exams/1"]').first().click();
      await page.waitForURL('**/student/exams/1');
      await page.getByText('考前检查', {exact:true}).first().waitFor();
      assert.equal(await page.locator('aside nav,button[aria-label="学生端导航"]').count(), 0);
      assert.equal(await menu.count(), 0);
      await page.getByRole('button', {name:'返回考试列表'}).click();
      await page.waitForURL('**/student/exams');
      await menu.waitFor();
      await page.setViewportSize({width:1366,height:768});
      assert.equal(await active.getAttribute('href'), '/student/exams');
      await trigger.click();
      await panel.getByRole('link', {name:'查看全部通知'}).click();
      await page.waitForURL('**/student/notifications');
      await panel.waitFor({state:'detached'});
      await page.locator('main').getByText('欢迎使用溯光', {exact:true}).waitFor();
      const search = page.getByPlaceholder('搜索通知');
      await search.fill('未命中测试内容');
      await page.getByText('没有匹配的通知').waitFor();
      await search.clear();
      await page.locator('main').getByText('欢迎使用溯光', {exact:true}).waitFor();
    } finally {
      await page.close();
    }
  }
  assert.deepEqual(errors, [], label + ' page errors: ' + errors.join(', '));
}

smoke(async harness => {
  const targets = {
    chrome: () => harness.browser,
    edge: () => chromium.launch({channel:'msedge'}),
    firefox: () => firefox.launch(),
    webkit: () => webkit.launch(),
  };
  const selected = process.argv.slice(2);
  for (const name of selected.length ? selected : Object.keys(targets)) {
    assert.ok(Object.hasOwn(targets,name));
    const browser = await targets[name]();
    try {
      await testBrowser(harness, browser, name);
      console.log(name, 'passed');
    } finally {
      if (browser !== harness.browser) await browser.close();
    }
  }
}).catch(error => {
  console.error(error.name, error.message?.split('\n')[0].slice(0,110),
    error.stack?.split('\n').find(line => line.includes('browsers-smoke.cjs')));
  process.exitCode = 1;
});
