const {smoke}=require('./desktop-smoke.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const names={'zh-CN':'简体中文',en:'English',ug:'ئۇيغۇرچە',bo:'བོད་ཡིག','mn-Mong':'ᠮᠣᠩᠭᠣᠯ ᠪᠢᠴᠢᠭ',ko:'조선말'};
const languages=['en','ug','bo','mn-Mong','ko','zh-CN'];
let stage='login';
const messages=language=>language==='zh-CN'?{}:JSON.parse(fs.readFileSync('src/i18n/messages/'+language+'.json','utf8'));
async function checkLanguage(page,language) {
  await page.waitForFunction(code=>document.documentElement.lang===code,language);
  assert.equal(await page.locator('html').getAttribute('dir'),'ltr');
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('header [data-locale-switcher]').count(),0);
}

async function change(page,language) {
  const settings=page.locator('[data-language-preference]');
  const trigger=settings.locator('[data-locale-switcher] button[role=combobox]');
  await trigger.waitFor();
  assert.equal(await page.locator('[data-locale-switcher]').count(),1);
  await trigger.click();
  const response=page.waitForResponse(r=>r.url().endsWith('/api/account')&&r.request().method()==='PATCH');
  await page.getByRole('option',{name:names[language],exact:true}).click();
  assert.equal((await response).status(),200);
  await checkLanguage(page,language);
  assert.equal((await (await page.request.get('/api/account')).json()).data.user.ui_locale,language);
}
smoke(async({browser,baseURL,loginRole})=>{
  const errors=[];
  const login=await browser.newPage({baseURL,viewport:{width:390,height:844}});
  login.setDefaultTimeout(10000);
  await login.goto('/');
  await login.waitForFunction(()=>document.querySelector('#captcha')?.value.length===4);
  for(const language of languages){
    stage='sign-in '+language;
    await login.evaluate(code=>localStorage.setItem('tracinglight.ui.locale',code),language);
    await login.reload();
    await login.waitForFunction(()=>document.querySelector('#captcha')?.value.length===4);
    await checkLanguage(login,language);
    assert.equal(await login.locator('[data-locale-switcher]').count(),0);
    assert.equal(await login.locator('#login-heading').innerText(),messages(language)['登录教学平台']??'登录教学平台');
    assert.ok(await login.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await login.close();
  const student=await loginRole(browser,baseURL,'student',errors);
  stage='open assistant';
  await student.goto('/student/assistant',{waitUntil:'domcontentloaded'});
  const editor=student.locator('textarea').first();
  await editor.fill('draft 123');
  stage='language change preserves the draft';
  assert.equal(await student.locator('[data-locale-switcher]').count(),0);
  const popup=student.waitForEvent('popup');
  await student.evaluate(()=>{window.open('/student/profile','_blank');});
  const profile=await popup;
  profile.setDefaultTimeout(12000);
  await change(profile,'ug');
  await checkLanguage(student,'ug');
  assert.equal(await editor.inputValue(),'draft 123');
  assert.equal(await editor.evaluate(el=>getComputedStyle(el).direction),'rtl');
  for(const language of ['bo','mn-Mong','ko','zh-CN','en']){
    stage='preference '+language;
    await change(profile,language);
  }
  stage='language sync retry at 320px';
  await profile.setViewportSize({width:320,height:844});
  const rejectSave=route=>route.request().method()==='PATCH'
    ? route.fulfill({status:503,body:'Unavailable'})
    : route.continue();
  await profile.route('**/api/account',rejectSave);
  const trigger=profile.locator('[data-language-preference] button[role=combobox]');
  await trigger.click();
  await profile.getByRole('option',{name:names.ug,exact:true}).click();
  await checkLanguage(profile,'ug');
  const retry=profile.getByRole('button',{name:'ماسقەدەملەش مەغلۇپ بولدى، قايتا سىناڭ',exact:true});
  await retry.waitFor();
  assert.equal(await retry.evaluate(el=>{
    const section=el.closest('[data-language-preference]').getBoundingClientRect();
    const button=el.getBoundingClientRect();
    return button.height>=44 && button.left>=section.left && button.right<=section.right && button.bottom<=section.bottom;
  }),true);
  await profile.unroute('**/api/account',rejectSave);
  const recovered=profile.waitForResponse(r=>r.url().endsWith('/api/account')&&r.request().method()==='PATCH');
  await retry.click();
  assert.equal((await recovered).status(),200);
  assert.equal((await (await profile.request.get('/api/account')).json()).data.user.ui_locale,'ug');
  await change(profile,'en');
  await profile.close();
  stage='separate accounts';
  for(const role of ['teacher','admin','ta']){
    stage=role+' profile';
    const user=await loginRole(browser,baseURL,role,errors);
    assert.equal((await (await user.request.get('/api/account')).json()).data.user.ui_locale,null);
    if(role==='ta')await user.setViewportSize({width:390,height:844});
    const container=role==='ta'?'header':'.app-shell > aside > footer';
    const link=user.locator(container+' a[href="/'+role+'/profile"]:visible').first();
    await link.waitFor();
    assert.equal(await user.locator('[data-locale-switcher]').count(),0);
    await link.click();
    await change(user,'en');
    await user.close();
  }
  assert.equal((await student.request.patch('/api/account',{data:{ui_locale:'other'}})).status(),400);
  await student.close();
  const fresh=await loginRole(browser,baseURL,'student',errors);
  stage='new browser session';
  await fresh.waitForFunction(()=>document.documentElement.lang==='en');
  await fresh.setViewportSize({width:390,height:844});
  for(const language of ['ug','bo','mn-Mong','ko','zh-CN','en']){
    stage='mobile preference '+language;
    await fresh.goto('/student/profile',{waitUntil:'domcontentloaded'});
    await change(fresh,language);
    stage='mobile home '+language;
    await fresh.goto('/student/learn',{waitUntil:'domcontentloaded'});
    await checkLanguage(fresh,language);
    await fresh.locator('main [role=progressbar]').first().waitFor();
    assert.equal(await fresh.locator('[data-locale-switcher]').count(),0);
    if(language==='ug'){
      const banner=fresh.locator('img[src*="study-banner"]').first();
      assert.equal(await banner.evaluate(el=>getComputedStyle(el).scale),'none');
      const ai=await fresh.locator('.app-shell > nav > a').boundingBox();
      assert.ok(ai && ai.x<60);
      await fresh.setViewportSize({width:1440,height:900});
      const rail=await fresh.locator('.app-shell > aside').boundingBox();
      assert.ok(rail && rail.x<80);
      await fresh.setViewportSize({width:390,height:844});
    }
    if(language==='mn-Mong'){
      const layout=await fresh.evaluate(()=>{
        const banner=document.querySelector('section:has(> img[src*="study-banner"])');
        const dock=document.querySelector('.app-shell > nav');
        const labels=[...document.querySelectorAll('.app-shell :is(header,nav,button,h1,h2) *')]
          .filter(el=>el.children.length===0 && el.getClientRects().length && /[ᠠ-ᡂ]/u.test(el.textContent));
        return {count:labels.length, horizontal:labels.every(el=>getComputedStyle(el).writingMode==='horizontal-tb'),
          banner:banner?.getBoundingClientRect().height,dock:dock?.getBoundingClientRect().height};
      });
      assert.ok(layout.count>=4 && layout.horizontal,JSON.stringify(layout));
      assert.ok(layout.banner>0 && layout.banner<300 && layout.dock>0 && layout.dock<105,JSON.stringify(layout));
    }
    assert.ok(await fresh.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  assert.deepEqual(errors,[]);
  console.log('All six languages, account sync, isolation, draft retention and mobile width OK');
}).catch(e=>{console.error(stage,e.name,e.stack?.split('\n').find(l=>l.includes('locale-smoke.cjs')));process.exitCode=1});

