const assert = require('node:assert/strict');
const { smoke } = require('./desktop-smoke.cjs');

const reply = [
  '## 队列的访问顺序',
  '',
  '队列遵循**先进先出**。',
  '',
  '> 从队尾加入，从队首取出。',
  '',
  '1. 查看队首。',
  '2. 保留队列里其余元素。',
  '',
  '~~~python',
  'values = [' + Array(45).fill('123456789').join(', ') + ']',
  '~~~',
  '',
  '| 操作 | 位置 |',
  '| --- | --- |',
  '| 加入 | 队尾 |',
  '',
  '[课程资料](/student/courses)',
].join('\n');

smoke(async ({ browser, baseURL, loginRole }) => {
  const errors = [];
  const page = await loginRole(browser, baseURL, 'student', errors);
  await page.route('**/api/ai/assistant', route => route.fulfill({ json: {
    success:true, data:[{ id:1, title:'示例答疑', updated_at:'2026-01-02T10:00:00Z' }],
  }}));
  await page.route('**/api/ai/assistant/session?id=1', route => route.fulfill({ json: {
    success:true, data:{ messages:[{ role:'user', content:'队列怎么访问？' }, { role:'assistant', content:reply }] },
  }}));
  await page.goto('/student/assistant');
  const bubble = page.locator('[data-message-role="assistant"]');
  await bubble.getByRole('heading', { name:'队列的访问顺序' }).waitFor();
  await bubble.getByRole('table').waitFor();
  await bubble.getByRole('link', { name:'课程资料' }).waitFor();
  await page.getByRole('button', { name:'复制回答' }).waitFor();
  for (const width of [320,390,1440]) {
    await page.setViewportSize({ width, height:844 });
    const metrics = await bubble.evaluate(element => {
      const style = getComputedStyle(element);
      const code = element.querySelector('pre');
      const scrolls = node => node.scrollWidth > node.clientWidth && getComputedStyle(node).overflowX === 'auto';
      return {
        transparent: style.backgroundColor === 'rgba(0, 0, 0, 0)' || style.backgroundColor === 'transparent',
        padded: Number.parseFloat(style.paddingInlineStart) >= 12,
        clipped: element.getBoundingClientRect().right > innerWidth + 1,
        scrollableCode: scrolls(code) || scrolls(code.querySelector('code')),
      };
    });
    assert.deepEqual(metrics,{ transparent:false, padded:true, clipped:false, scrollableCode:true });
  }
  assert.deepEqual(errors,[]);
  console.log('Assistant reply bubble and Markdown layout at 320, 390, and 1440px verified');
}).catch(error => { console.error(error.name, error.stack?.split('\n').find(line => line.includes('chat-bubble-smoke'))); process.exitCode=1; });
