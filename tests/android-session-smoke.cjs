const assert = require('node:assert/strict');
const { smoke } = require('./desktop-smoke.cjs');
const { DEMO_STUDENTS, demoPassword } = require('../src/lib/demo-accounts.ts');

smoke(async ({ browser, baseURL }) => {
  const clients=[];
  const sessions=new Set();
  try {
    for (const [days, userAgent] of [[7, 'TraceTestBrowser'], [30, 'TraceTestBrowser TracingLightAndroid/1'],[30,'TraceTestBrowser TracingLightDesktop/1']]) {
      const context = await browser.newContext({ baseURL, userAgent });
      clients.push(context);
      const username = DEMO_STUDENTS[0].username;
      const response = await context.request.post('/api/auth/login', { data: { username, password: demoPassword(username) } });
      assert.equal(response.status(), 200);
      const cookie = (await context.cookies()).find(c => c.name === 'tracinglight_token');
      assert.ok(cookie?.httpOnly);
      assert.ok(Math.abs(cookie.expires - Date.now() / 1000 - days * 86400) < 10);
      const jwtPayload = JSON.parse(Buffer.from(cookie.value.split('.')[1], 'base64url').toString());
      assert.equal(jwtPayload.exp - jwtPayload.iat, days * 86400);
      assert.ok(jwtPayload.jti);
      sessions.add(jwtPayload.jti);
    }
    assert.equal(sessions.size,3);
    for(const context of clients) assert.equal((await context.request.get('/api/account')).status(),200);
    while (clients.length) {
      const context=clients[0];
      assert.equal((await context.request.post('/api/auth/logout')).status(), 200);
      assert.equal((await context.request.get('/api/account')).status(), 401);
      await context.close();
      clients.shift();
      for (const other of clients) assert.equal((await other.request.get('/api/account')).status(),200);
    }
  } finally { await Promise.all(clients.map(client=>client.close())); }
  console.log('Concurrent web, Android and Windows sessions: independent logout, lifetime and HttpOnly OK');
}).catch(error => { console.error(error.name, error.stack?.split('\n').find(line => line.includes('android-session-smoke'))); process.exitCode = 1; });
