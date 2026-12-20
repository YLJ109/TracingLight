const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function run() {
  const {
    TL_BASE_URL = 'http://127.0.0.1:5000',
    TL_REVIEW_USERNAME: username,
    TL_REVIEW_PASSWORD: password,
    TL_REVIEW_ASSIGNMENT_ID: assignmentId,
    TL_REVIEW_STUDENT_ID: studentId,
  } = process.env;
  assert.ok(username && password && /^\d+$/.test(assignmentId || '') && /^\d+$/.test(studentId || ''),
    'Set TL_REVIEW_USERNAME, TL_REVIEW_PASSWORD, TL_REVIEW_ASSIGNMENT_ID and TL_REVIEW_STUDENT_ID for a graded lab with a submitted DOCX and a reference answer.');

  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 950 } });
    const login = await context.request.post(TL_BASE_URL + '/api/auth/login', { data: { username, password } });
    assert.equal(login.status(), 200);
    const { user } = await login.json();
    await context.addInitScript(value => localStorage.setItem('tracinglight_user', JSON.stringify(value)), user);

    const page = await context.newPage();
    const nativeDialogs = [];
    page.on('dialog', async dialog => {
      nativeDialogs.push(dialog.type());
      await dialog.dismiss();
    });
    await page.goto(TL_BASE_URL + '/teacher/assignments/' + assignmentId + '/grade?studentId=' + studentId);
    const report = page.locator('section').filter({ has: page.getByRole('heading', { name: '学生作答', exact: true }) }).last();
    const reference = page.getByRole('heading', { name: '参考答案', exact: true });
    const reviewRail = page.locator('aside').filter({ has: reference });
    await report.getByRole('button', { name: '预览', exact: true }).click();
    await report.locator('.tl-docx-host section').first().waitFor();
    assert.equal(await reference.count(), 1);

    for (const width of [1920, 1440, 1280, 390]) {
      await page.setViewportSize({ width, height: 950 });
      const reportBox = await report.boundingBox();
      const railBox = await reviewRail.boundingBox();
      const referenceBox = await reference.boundingBox();
      const formBox = await reviewRail.locator('form').boundingBox();
      assert.ok(reportBox && railBox && referenceBox && formBox);
      assert.ok(referenceBox.y >= formBox.y + formBox.height);
      if (width >= 1280) assert.ok(railBox.x >= reportBox.x + reportBox.width);
      else assert.ok(railBox.y >= reportBox.y + reportBox.height);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      console.log('Width ' + width + 'px, report ' + Math.round(reportBox.width) + 'px, reference below grading controls.');
    }

    let regradeRequests = 0;
    await page.route('**/regrade-objective', async route => {
      regradeRequests += 1;
      await route.fulfill({ json: { success: true, updated: 0, correctedToZero: 0, correctedToFull: 0 } });
    });
    const regrade = reviewRail.getByRole('button', { name: '客观题按规则重算' });
    const confirm = page.getByRole('alertdialog');
    await regrade.click();
    await confirm.getByRole('heading', { name: '重新计算客观题评分？' }).waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await confirm.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.textContent?.includes('客观题按规则重算'));
    assert.equal(regradeRequests, 0);

    await regrade.click();
    const response = page.waitForResponse(result => result.url().endsWith('/regrade-objective'));
    await confirm.getByRole('button', { name: '确认重算' }).click();
    await response;
    await confirm.waitFor({ state: 'hidden' });
    assert.equal(regradeRequests, 1);

    const confirmRemaining = reviewRail.getByRole('button', { name: /确认剩余/ });
    await confirmRemaining.click();
    await confirm.getByRole('heading', { name: '确认剩余评分？' }).waitFor();
    await confirm.getByRole('button', { name: '取消' }).click();
    await confirm.waitFor({ state: 'hidden' });

    const comment = reviewRail.getByRole('textbox', { name: '教师评语' });
    const currentUrl = page.url();
    await comment.fill('布局回归检查中的未保存评语');
    await page.getByRole('button', { name: '下一人' }).click();
    await confirm.getByRole('heading', { name: '放弃未保存的修改？' }).waitFor();
    await confirm.getByRole('button', { name: '取消' }).click();
    await confirm.waitFor({ state: 'hidden' });
    assert.equal(page.url(), currentUrl);
    assert.equal(await comment.inputValue(), '布局回归检查中的未保存评语');
    assert.deepEqual(nativeDialogs, []);
    console.log('Styled confirmation supports Escape, restores focus and submits one request only on confirmation.');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
