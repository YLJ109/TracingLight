// Run against an isolated production build via the desktop smoke harness.
const assert = require('node:assert/strict');
const path = require('node:path');
const { smoke } = require('./desktop-smoke.cjs');

let stage = 'login';
const button = (root, name) => root.getByRole('button', { name, exact: true });
const fits = locator => locator.evaluate(element => element.scrollWidth <= element.clientWidth + 1);

async function checkUsers(page) {
  const panel = page.locator('main [data-slot="table-container"]');
  const add = await button(page, '新增用户').boundingBox();
  const batch = await button(page, '批量导入').boundingBox();
  assert.equal(add.y, batch.y, 'account actions split across lines');
  assert.ok(await fits(panel), 'account controls require horizontal scrolling');
  const row = panel.locator('tbody tr').filter({ hasText: 'stu_0_0' }).first();
  await button(row, '管理').click();
  await row.getByRole('combobox', {name:/班级/}).waitFor();
  assert.ok(await fits(panel), 'account editor exceeds list width');
  await button(row, '完成').click();
  await button(row, '管理').waitFor();
}

async function checkMap(page) {
  const bar = page.locator('main footer');
  assert.ok(await fits(bar), 'map controls exceed canvas width');
  const course = await page.getByRole('combobox', {name:'图谱课程'}).boundingBox();
  const tools = page.getByTitle('更多图谱工具');
  const box = await tools.boundingBox();
  const input = await page.getByPlaceholder('搜索知识点').boundingBox();
  assert.equal(course.y,input.y);
  assert.equal(input.y,box.y);
  assert.ok(box.height>=44 && box.width>=44);
  await tools.click();
  const full = await button(page,'全屏').boundingBox();
  const png = await page.getByTitle('导出PNG').boundingBox();
  assert.ok(full.height >= 44 && png.height >= 44);
  assert.ok(png.x>=0 && png.x+png.width<=page.viewportSize().width);
  await tools.click();
  for (const name of ['脉络','环图','树图','放大图谱','缩小图谱','适应画布']) {
    const box = await button(page, name).boundingBox();
    assert.ok(box.height >= 44 && box.width >= 44, name);
  }
}

async function suite({ browser, baseURL, loginRole }) {
  const errors = [];
  for (const [role, screen, ready] of [
    ['admin', 'users', 'main tbody tr'],
    ['teacher', 'analytics', 'main ol a[href*="ai_kp_id"]'],
    ['student', 'knowledge-graph', 'main svg [data-node]'],
  ]) {
    const page = await loginRole(browser, baseURL, role, errors);
    stage = screen;
    await page.goto('/' + role + '/' + screen);
    await page.locator(ready).first().waitFor();
    for (const [width, height] of [[390,844],[320,568],[1280,720],[1366,768],[1440,900]]) {
      stage = screen + ' ' + width;
      await page.setViewportSize({ width, height });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      assert.ok(await fits(page.locator('.page-surface')), 'page overflows');
      if (process.env.TL_SCREENSHOTS) {
        await page.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'v1-'+screen+'-'+width+'.png'),animations:'disabled'});
      }
      if (width >= 768) continue;
      if (role === 'admin') await checkUsers(page);
      if (role === 'student') await checkMap(page);
      if (role === 'teacher') {
        const links = page.locator(ready);
        assert.ok(await links.evaluateAll(items => items.length > 0 && items.every(a => {
          const label = a.parentElement.querySelector('span:nth-child(2)');
          return label.clientWidth >= 100 && a.getBoundingClientRect().height >= 44;
        })), 'knowledge names or links are cramped');
      }
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('Account editor, teaching insights and knowledge graph fit all tested widths');
}

smoke(suite).catch(error => {
  console.error(stage, error.name, error.stack?.split('\n').find(line => line.includes('visual-smoke.cjs')));
  process.exitCode = 1;
});
