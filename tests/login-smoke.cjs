// Run after pnpm build. Exercises the login page against the isolated demo database.
const assert = require('node:assert/strict');
const path = require('node:path');
const { smoke } = require('./desktop-smoke.cjs');

let stage = 'initial render';
smoke(async ({browser, baseURL}) => {
  const page = await browser.newPage({baseURL});
  const errors = [];
  page.on('pageerror', err => errors.push(err.name));
  const button = name => page.getByRole('button', {name, exact:true});
  const account = page.locator('#username');
  const password = page.locator('#password');
  const captcha = page.locator('#captcha');
  await page.goto('/');
  await page.waitForFunction(() => document.querySelector('#captcha')?.value.length === 4);
  await page.getByRole('heading', {name:'登录教学平台'}).waitFor();
  assert.ok(await account.inputValue());
  await account.clear();
  await password.clear();
  await password.blur();
  for (const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[900,1200],[768,1024],[390,844],[375,667],[320,568],[667,375]]) {
    stage = 'layout ' + width;
    await page.setViewportSize({width, height});
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map(image => image.decode()));
    });
    assert.ok(await page.locator('img[src*="login-campus"]').isVisible());
    assert.ok(await page.locator('img[src="/logo.png"]').isVisible());
    const metrics = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      submit: document.querySelector('button[type=submit]').getBoundingClientRect().bottom,
      roles: [...document.querySelectorAll('button[aria-pressed]')].map(b=>b.getBoundingClientRect().height),
    }));
    assert.ok(metrics.overflow <= 1);
    assert.equal(metrics.roles.length, 4);
    assert.ok(metrics.roles.every(h => h >= 44));
    if (height >= 568) assert.ok(metrics.submit <= height, 'Login button below viewport');
    if (process.env.TL_SCREENSHOTS) {
      await page.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'login-new-'+width+'.png')});
    }
  }
  stage = 'role change and password visibility';
  await page.setViewportSize({width:320,height:568});
  await button('教师端').click();
  assert.ok(await account.inputValue());
  await button('显示密码').click();
  assert.equal(await password.getAttribute('type'), 'text');
  await button('助教端').click();
  assert.equal(await password.getAttribute('type'), 'password');
  assert.equal(await account.inputValue(), 'ta_demo_1');
  assert.ok(await password.inputValue());
  await page.getByText('切换演示账号').click();
  const assistants=page.getByRole('dialog');
  await assistants.waitFor();
  assert.equal(await assistants.locator('button').filter({hasText:'ta_demo_'}).count(),2);
  await assistants.getByText('ta_demo_2',{exact:true}).click();
  await assistants.waitFor({state:'hidden'});
  assert.equal(await account.inputValue(), 'ta_demo_2');
  assert.equal(await button('助教端').getAttribute('aria-pressed'),'true');
  await button('登录').click();
  await page.waitForURL('**/ta');
  await page.getByText('作业提交进度').waitFor();
  const scope=await (await page.request.get('/api/ta')).json();
  assert.deepEqual(scope.courses.map(c=>c.id),[3,4]);
  assert.ok(scope.items.length);
  assert.equal((await page.request.get('/api/ta?course=1')).status(),403);
  await page.request.post('/api/auth/logout');
  await page.goto('/');
  await page.waitForFunction(()=>document.querySelector('#captcha')?.value.length===4);
  await button('助教端').click();
  await button('使用个人账号').click();
  assert.equal(await account.inputValue(), '');
  assert.equal(await password.inputValue(), '');
  assert.ok(await account.evaluate(el=>document.activeElement===el));
  await button('登录').click();
  await page.getByRole('alert').getByText('请输入账号和密码').waitFor();
  await button('学生端').click();
  stage = 'demo sheet and retry';
  await page.getByText('切换演示账号').click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await dialog.locator('button').first().click();
  await dialog.waitFor({state:'hidden'});
  await captcha.clear();
  await button('登录').click();
  await page.getByRole('alert').getByText('验证码错误').waitFor();
  await button('刷新验证码').click();
  assert.equal((await captcha.inputValue()).length, 4);
  await button('登录').click();
  await page.waitForURL('**/student/learn');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Login artwork, 10 layouts, role switch, password reset, demo sheet and login retry OK');
}).catch(err => {
  console.error(stage, err.name, err.stack?.split('\n').find(l=>l.includes('login-smoke.cjs')));
  process.exitCode = 1;
});
