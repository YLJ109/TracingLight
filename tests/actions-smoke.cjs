// Production build with the isolated demo server from desktop-smoke.
const assert = require('node:assert/strict');
const path = require('node:path');
const { smoke } = require('./desktop-smoke.cjs');

let stage = 'login';
const action = (scope, name) => scope.getByRole('button', { name, exact:true }).first();

async function inspect(page, role, target, width, height) {
  stage = role + '/' + target + ' ' + width;
  await page.setViewportSize({width, height});
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const work = target === 'assignments';
  const main = page.locator('.page-surface');
  const search = main.getByRole('searchbox');
  const reset = action(main,'重置');
  const items = main.locator(work || role==='student' ? 'ul li' : 'tbody tr');
  await items.first().waitFor();
  assert.ok(await main.evaluate(el => el.scrollWidth <= el.clientWidth), 'workspace overflow');
  if (process.env.TL_SCREENSHOTS && [320,390,1366].includes(width)) {
    await page.screenshot({path:path.join(process.env.TL_SCREENSHOTS, 'a1-'+role+'-'+target+'-'+width+'.png'), animations:'disabled'});
  }
  if (width >= 768) return;

  const controls = main.locator('input[type=search], [role=combobox], [role=tab], [data-slot=button]:not(nav *)');
  const bad = await controls.evaluateAll(nodes => nodes.filter(node => {
    const rect = node.getBoundingClientRect();
    return rect.width && (rect.height < 44 || rect.width < 44 || rect.left < 0 || rect.right > innerWidth);
  }).map(node => node.getAttribute('data-slot') || node.tagName));
  assert.deepEqual(bad, [], 'all filter and row controls must fit mobile touch targets: '+bad.join(','));
  assert.ok(await items.evaluateAll(rows => rows.every(el => el.scrollWidth <= el.clientWidth+1)), 'list row overflow');
  if (work || role==='student') {
    const [course, status] = await Promise.all(['课程','状态'].map(name => main.getByRole('combobox',{name,exact:true}).boundingBox()));
    assert.equal(course.y,status.y);
    assert.equal((await search.boundingBox()).y,(await reset.boundingBox()).y);
    if (role === 'teacher') {
      const first = items.first();
      await action(first,'学生').click();
      await first.locator('a[href^="/teacher/students/"]').first().waitFor();
      await action(first,'收起').click();
      await first.locator('a[href^="/teacher/students/"]').first().waitFor({state:'detached'});
    }
  }
  await search.fill('不存在的任务-0000');
  await main.getByText(work?'没有匹配的作业':'没有匹配的考试',{exact:true}).waitFor();
  await reset.click();
  await items.first().waitFor();
  assert.equal(await search.inputValue(),'');
}

smoke(async ({browser,baseURL,loginRole}) => {
  const errors = [];
  for (const role of ['student','teacher']) {
    const page = await loginRole(browser,baseURL,role,errors);
    for (const target of ['assignments','exams']) {
      await page.goto('/'+role+'/'+target);
      for (const [w,h] of [[1366,768],[1280,720],[1440,900],[390,844],[320,640]]) {
        await inspect(page,role,target,w,h);
      }
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Assignment and exam controls fit all 20 layouts. Search reset and student expansion OK.');
}).catch(error => {
  console.error(stage,error.name,error.stack?.split('\n').find(line => line.includes('actions-smoke.cjs')));
  process.exitCode=1;
});
