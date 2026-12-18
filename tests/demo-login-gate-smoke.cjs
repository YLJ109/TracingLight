// Uses two isolated production servers to check release and demo behavior.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { smoke } = require('./desktop-smoke.cjs');
const { demoOfRole, demoPassword } = require('../src/lib/demo-accounts.ts');
const { hashPassword } = require('../src/lib/password.ts');

const user = demoOfRole('student');
const changed = randomBytes(24).toString('hex');

async function rotatePassword(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(file));
  try {
    db.run('UPDATE user SET password = ? WHERE username = ?', [hashPassword(changed), user.username]);
    assert.equal(db.getRowsModified(), 1);
    fs.writeFileSync(file, db.export());
  } finally {
    db.close();
  }
}

(async () => {
  process.env.TL_ENABLE_DEMO_LOGIN = 'false';
  await smoke(async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL });
    const catalog = page.waitForResponse(r => r.url().endsWith('/api/auth/login') && r.request().method() === 'GET');
    await page.goto('/');
    assert.deepEqual(await (await catalog).json(), { users: [] });
    assert.equal(await page.locator('#username').inputValue(), '');
    assert.equal(await page.locator('#password').inputValue(), '');
    assert.equal(await page.getByRole('button', { name: /切换演示账号/ }).count(), 0);
    const admin = demoOfRole('admin');
    assert.equal((await page.request.post('/api/auth/login', {
      data: { username: admin.username, password: demoPassword(admin.username) },
    })).status(), 401);
    assert.equal((await page.request.post('/api/auth/login', {
      data: { username: user.username, password: changed },
    })).status(), 200);
    assert.equal((await page.request.get('/api/account')).status(), 200);
  }, rotatePassword);

  process.env.TL_ENABLE_DEMO_LOGIN = 'true';
  await smoke(async ({ browser, baseURL, loginRole }) => {
    const errors = [];
    const page = await loginRole(browser, baseURL, 'student', errors);
    assert.equal((await page.request.get('/api/account')).status(), 200);
    assert.deepEqual(errors, []);
  });
  console.log('Release demo gate and explicit local demo opt-in verified');
})().catch(error => {
  console.error(error.name, error.stack?.split('\n').find(line => line.includes('demo-login-gate-smoke')));
  process.exitCode = 1;
});
