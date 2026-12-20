const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { TL_BASE_URL: base, TL_ARCHIVE_USER: username, TL_ARCHIVE_PASSWORD: password,
  TL_ARCHIVE_ASSIGNMENT: id, TL_ARCHIVE_STUDENT: student } = process.env;
assert.ok(base && username && password && /^\d+$/.test(id), 'Provide an archived assignment, account and test origin');
assert.ok(!student || /^\d+$/.test(student));

(async () => {
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    for (const width of [1920, 1280, 390]) {
      const ctx = await browser.newContext({viewport:{width,height:850},reducedMotion:'reduce'});
      const login = await ctx.request.post(base+'/api/auth/login', {data:{username,password}});
      assert.equal(login.status(), 200);
      await ctx.addInitScript(u => localStorage.setItem('tracinglight_user',JSON.stringify(u)), (await login.json()).user);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base + (student ? '/teacher/assignments/'+id+'/grade?studentId='+student : '/student/assignments/'+id));
      const cards = page.locator('article[data-archive-number]');
      await cards.first().waitFor();
      const total = await cards.count();
      assert.ok(total > 2);
      assert.equal(await cards.locator('[data-answer-type]').count(),total);
      const fields=await cards.evaluateAll(items=>items.map(item=>{
        const panel=item.querySelector('[data-answer-type]');
        const sections=panel.querySelectorAll('section');
        const own=sections[0].innerText;
        return {
          separated: !/正确答案[：:]|参考答案[：:]|教师批语[：:]/.test(own),
          visible: !!own.trim() && panel.getBoundingClientRect().width>0,
          judgment: panel.dataset.answerType!=='judgment' || /正确|错误|未作答/.test(own),
          fits: panel.scrollWidth<=panel.clientWidth+1,
        };
      }));
      assert.ok(fields.every(f=>f.separated&&f.visible&&f.judgment&&f.fits),'answer blocks must be separate, readable and fit');
      const nav = page.locator('nav[aria-label="答题卡"]:visible');
      const mobile = page.getByRole('button',{name:/答题卡/}).first();
      if (width < 1024) await mobile.click();
      else assert.ok((await nav.boundingBox()).x >= (await cards.first().boundingBox()).x + (await cards.first().boundingBox()).width);
      assert.equal(await nav.locator('button').count(),total);
      const middle = Math.floor(total/2);
      await nav.locator('button').nth(middle).click();
      await page.waitForFunction(n => {
        const r=document.querySelectorAll('[data-archive-number]')[n].getBoundingClientRect();
        return r.top >= 0 && r.top < innerHeight/2;
      }, middle);
      assert.equal(await cards.count(),total);
      if (width<1024) await mobile.click();
      await nav.locator('button').nth(middle).filter({visible:true}).waitFor();
      assert.equal(await nav.locator('button').nth(middle).getAttribute('aria-current'),'true');
      if (width<1024) await page.keyboard.press('Escape');
      await cards.last().evaluate(el=>el.scrollIntoView({block:'start'}));
      if (width<1024) await mobile.click();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('nav[aria-label="答题卡"]')).some(nav=>
        nav.clientWidth && nav.querySelector('button[aria-current="true"]')?.innerText===String(document.querySelectorAll('[data-archive-number]').length)));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      console.log(width, total, 'continuous cards, navigation and scroll tracking OK');
      await ctx.close();
    }
  } finally {await browser.close();}
})().catch(err=>{ console.error(err.message); process.exitCode=1; });
