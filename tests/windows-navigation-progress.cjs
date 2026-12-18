const { test } = require('node:test');
const { chromium } = require('playwright');
const path = require('node:path');

test('desktop navigation gives feedback until the page changes', async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      const bridge = new EventTarget();
      bridge.postMessage = () => {};
      window.chrome.webview = bridge;
      const attach = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (options) {
        return attach.call(this, this.localName === 'tl-caption' ? { mode: 'open' } : options);
      };
    });
    await page.addInitScript({ path: path.join(__dirname, '../desktop/window.js') });
    await page.route('http://127.0.0.1:5000/**', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><main style="margin:65px">
        <a href="/student/courses">Courses</a>
        <a href="#more">Details</a>
        <p id="more">Details section</p>
      </main><script>
        document.querySelector('a').onclick = event => { event.preventDefault(); };
      </script>`,
    }));
    await page.goto('http://127.0.0.1:5000/');
    const progress = page.locator('tl-caption .page-progress');
    await progress.waitFor({ state: 'attached' });
    await page.getByText('Courses', { exact: true }).click();
    await progress.waitFor({ state: 'visible', timeout: 1000 });
    await page.evaluate(() => history.pushState({}, '', '/student/courses'));
    await progress.waitFor({ state: 'hidden', timeout: 1000 });
    await page.getByText('Details', { exact: true }).click();
    await progress.waitFor({ state: 'hidden', timeout: 1000 });
    await page.evaluate(() => {
      history.pushState({}, '', '/');
      window.chrome.webview.dispatchEvent(new MessageEvent('message', { data: 'exam' }));
    });
    await page.getByText('Courses', { exact: true }).click();
    await progress.waitFor({ state: 'hidden', timeout: 1000 });
  } finally {
    await browser.close();
  }
});
