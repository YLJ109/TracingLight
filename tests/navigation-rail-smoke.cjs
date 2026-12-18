// Uses an isolated production server with synthetic accounts. The real AI provider is disabled.
const assert=require('node:assert/strict');
const {smoke}=require('./desktop-smoke.cjs');
const path=require('node:path');

let stage='start';
smoke(async({browser,baseURL,loginRole})=>{
  const errors=[];
  for (const [role,ai] of [['student','/student/assistant'],['teacher','/teacher/ai-generate'],['admin',null]]) {
    stage=role+' desktop';
    const page=await loginRole(browser,baseURL,role,errors);
    const rail=page.locator('.app-shell > aside');
    await rail.locator('nav').waitFor();
    await rail.getByText('溯光',{exact:true}).waitFor();
    await rail.locator('img[src="/logo.png"]').evaluate(img=>img.decode());
    const fonts=await page.evaluate(async()=>{
      await document.fonts.ready;
      const test=async text=>(await document.fonts.load('500 14px '+getComputedStyle(document.body).fontFamily,text))
        .filter(font=>font.status==='loaded').map(font=>font.family.replace(/["']/g,''));
      return [await test('溯光课程学习'),await test('Inter 2026')];
    });
    assert.ok(fonts[0].includes('Noto Sans SC')&&fonts[1].includes('Inter'));
    await rail.locator('svg image').first().evaluate(async el=>{
      const icon=new Image();
      icon.src=el.getAttribute('href');
      await Promise.race([icon.decode(), new Promise((_,reject)=>setTimeout(()=>reject(new Error('Image decode timed out')),8000))]);
      if(icon.naturalWidth<300)throw Error('Low resolution navigation image');
    });
    const links=rail.locator('nav a');
    assert.equal(await links.count(),9);
    assert.equal(await links.locator('svg').count(),9);
    const detached=rail.locator(':scope > a');
    assert.equal(await detached.count(),ai?1:0);
    if (ai) assert.equal(await detached.getAttribute('href'),ai);
    const account=rail.locator(':scope > footer');
    const profile=account.locator(':scope > a[href="/'+role+'/profile"]');
    await profile.waitFor();
    const logout=account.getByRole('button',{name:'退出登录'});
    assert.equal(await logout.count(),0);
    await profile.hover();
    await logout.waitFor();
    await logout.hover();
    await account.getByRole('link',{name:'个人中心',exact:true}).waitFor();
    await page.mouse.move(440,300);
    await logout.waitFor({state:'hidden'});
    await profile.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.ok(await logout.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Escape');
    assert.ok(await profile.evaluate(el=>el===document.activeElement));
    assert.equal(await logout.count(),0);
    await profile.evaluate(el=>el.blur());
    assert.equal(await page.locator('main > header button[aria-label="退出登录"]:visible').count(),0);
    for(const [width,height] of [[1920,944],[1440,900],[1280,720],[1024,650],[1024,600],[1024,550],[800,390],[1024,600],[1024,650],[1280,768],[800,390]]) {
      stage=role+' '+width+'x'+height;
      await page.setViewportSize({width,height});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const box=await rail.boundingBox();
      assert.ok(box.width<=120 && box.y+box.height<=height);
      const panel=await rail.locator(':scope > div').boundingBox();
      const tile=await links.first().boundingBox();
      assert.ok(Math.abs(tile.x-panel.x-8)<0.5,'left rail inset');
      assert.ok(Math.abs(panel.x+panel.width-tile.x-tile.width-8)<0.5,'right rail inset');
      assert.ok(Math.abs(box.width-panel.width-26)<0.5,'workspace follows the panel width');
      assert.ok(await rail.locator(':scope > div').evaluate(el=>{
        const style=getComputedStyle(el);
        return ['borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius']
          .every(prop=>parseFloat(style[prop])>=el.offsetWidth/2);
      }));
      const card=await account.boundingBox();
      const compact=await rail.evaluate(el=>el.hasAttribute('data-compact'));
      const branded=await rail.locator('img[src="/logo.png"]').isVisible();
      assert.ok(!branded || !!card,'brand must not outlast the account');
      assert.equal(!!card,!compact);
      if(height<=550)assert.equal(compact,true);
      if(height>=768)assert.ok(branded && card);
      if(height===(ai?650:600)) {
        assert.ok(!branded && card,'hide only the brand when the account still fits');
        assert.equal(await page.getByRole('button',{name:/端导航$/}).isVisible(),false);
        if(process.env.TL_SCREENSHOTS)await rail.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'no-logo-'+role+'.png')});
      }
      if (card) {
        assert.equal(card.width,card.height);
        assert.equal(card.x+card.width/2,panel.x+panel.width/2);
        assert.ok(card.y>=panel.y+panel.height && card.width>=44);
        assert.ok(height-card.y-card.height>=0 && height-card.y-card.height<=14);
      }
      if(width===1920) {
        assert.ok(Math.abs(card.y-884)<2);
        if(process.env.TL_SCREENSHOTS)await rail.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'sidebar-'+role+'.png')});
        await profile.hover();
        await logout.waitFor();
        if(process.env.TL_SCREENSHOTS)await page.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'account-'+role+'.png'),clip:{x:0,y:height-230,width:380,height:230}});
        await page.mouse.move(440,300);
      }
      const icon=await links.first().locator('svg').boundingBox();
      const squares=await links.evaluateAll(nodes=>nodes.every(node=>{
        const {width,height}=node.getBoundingClientRect();
        return width>=44 && Math.abs(width-height)<0.1 && node.scrollHeight<=node.clientHeight+1;
      }));
      assert.ok(squares,'navigation tiles must stay square and fit their content');
      assert.ok(Math.abs(icon.x+icon.width/2-panel.x-panel.width/2)<=1,'scrollbar must not shift icons');
      if (height===600) {
        assert.ok(await rail.locator('nav').evaluate(el=>el.scrollHeight<=el.clientHeight));
        if(process.env.TL_SCREENSHOTS)await rail.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'compact-'+role+'.png')});
      }
      if (height===550) {
        await page.getByRole('button',{name:/端导航$/}).click();
        const menu=page.getByRole('dialog');
        await menu.locator('a[href="/'+role+'/profile"]').waitFor();
        await menu.getByRole('button',{name:'退出登录'}).waitFor();
        await page.keyboard.press('Escape');
        await menu.waitFor({state:'hidden'});
      }
      if (height===390) {
        const list=rail.locator('nav');
        await page.evaluate(()=>document.activeElement?.blur());
        await page.mouse.move(440,300);
        const info=await list.evaluate(el=>({
          overflow:el.scrollHeight>el.clientHeight,
          arrows:getComputedStyle(el,'::-webkit-scrollbar-button').display,
          thumb:getComputedStyle(el,'::-webkit-scrollbar-thumb').backgroundColor,
          width:getComputedStyle(el,'::-webkit-scrollbar').width,
        }));
        assert.equal(info.overflow,true);
        assert.equal(info.arrows,'none');
        assert.equal(info.width,'7px');
        await list.hover();
        assert.notEqual(await list.evaluate(el=>getComputedStyle(el,'::-webkit-scrollbar-thumb').backgroundColor),info.thumb);
        await page.mouse.wheel(0,-1000);
        await page.waitForFunction(()=>document.querySelector('.app-shell > aside nav').scrollTop===0);
        if(process.env.TL_SCREENSHOTS)await rail.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'scroll-'+role+'.png')});
        await page.mouse.wheel(0,120);
        await page.waitForFunction(()=>document.querySelector('.app-shell > aside nav').scrollTop>0);
        await page.mouse.move(440,300);
      }
      assert.ok(icon.width>=(height>660?28:24));
      assert.equal(await links.locator('svg image').count(),9);
      if(ai) {
        const button=await detached.boundingBox();
        const list=await rail.locator('nav').boundingBox();
        assert.ok(button.width>=44&&button.height>=44&&button.y+button.height<=height);
        assert.ok(button.y>list.y+list.height);
        if(card)assert.ok(button.y+button.height<card.y);
      }
      await links.first().focus();
      for (let n=1;n<9;n++) await page.keyboard.press('Tab');
      assert.ok(await links.last().evaluate(el=>document.activeElement===el));

      await page.waitForFunction(()=>{const r=document.activeElement.getBoundingClientRect();const nav=document.activeElement.closest('nav').getBoundingClientRect();return r.bottom<=nav.bottom+1 && r.top>=nav.top-1;});
    }
    if (ai) {
      await detached.press('Enter');
      await page.waitForURL('**'+ai);
      await rail.locator(':scope > a[aria-current=page]').waitFor();
      assert.equal(await rail.locator('nav a[aria-current=page]').count(),0);
    }
    await page.setViewportSize({width:1366,height:768});
    await profile.click();
    await page.waitForURL('**/'+role+'/profile');
    await rail.locator('footer a[aria-current="page"]').waitFor();
    await links.first().waitFor();
    await rail.locator('nav a[href="/'+role+'/courses"]').click();
    await page.waitForURL('**/'+role+'/courses');
    await rail.locator('nav a[aria-current=page]').waitFor();
    await page.locator('main h2, main tbody tr').first().waitFor();
    if(process.env.TL_SCREENSHOTS)await page.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'rail-'+role+'.png')});
    await page.setViewportSize({width:390,height:844});
    assert.equal(await rail.isVisible(),false);
    const mobile=page.getByRole('navigation',{name:'快捷导航'});
    assert.equal(await mobile.locator('a').count(),ai?6:5);
    const capsule=mobile.locator(':scope > div');
    const items=capsule.locator('a');
    assert.equal(await items.count(),5);
    if(role==='student'){
      assert.deepEqual(await items.locator(':scope > span:last-child').allTextContents(),['首页','课程','消息','学情','我的']);
      await page.waitForFunction(()=>{
        const badge=document.querySelector('button[aria-label="消息中心"] span');
        const count=document.querySelector('nav[aria-label="快捷导航"] a[href="/student/notifications"] span span');
        return badge?.textContent && count?.textContent===badge.textContent;
      });
    }
    for (const width of [320,390]) {
      await page.setViewportSize({width,height:740});
      const pill=await capsule.boundingBox();
      assert.ok(pill.x>0 && pill.x+pill.width<width && pill.y+pill.height<740);
      assert.ok(await items.evaluateAll(links=>links.every(link=>{
        const box=link.getBoundingClientRect();
        return box.width>=44 && box.height>=44;
      })));
      if(ai){
        const avatar=await mobile.locator(':scope > a').boundingBox();
        assert.ok(avatar.width===avatar.height && avatar.width>=56 && avatar.x>0);
        assert.ok(avatar.x+avatar.width<pill.x && Math.abs(avatar.y-pill.y)<1);
      }
    }
    if(ai) {
      const shortcut=mobile.locator(':scope > a');
      assert.equal(await shortcut.getAttribute('href'),ai);
      await shortcut.click();
      await page.waitForURL('**'+ai);
      if (role==='student') {
        await page.getByLabel('课程问题').waitFor();
        assert.equal(await mobile.count(),0);
        await page.getByRole('button',{name:'历史对话'}).click();
        await page.getByRole('dialog').waitFor();
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({state:'hidden'});
        await page.getByRole('button',{name:/理解概念/}).first().click();
        const input=page.getByLabel('课程问题');
        assert.ok((await input.inputValue()).length>0);
        for(const height of [740,390]) {
          await page.setViewportSize({width:390,height});
          await page.waitForFunction(()=> {
            const send=document.querySelector('button[aria-label="发送问题"]').getBoundingClientRect();
            const add=document.querySelector('button[aria-label="上传附件"]').getBoundingClientRect();
            const field=document.querySelector('textarea[aria-label="课程问题"]').getBoundingClientRect();
            return Math.abs(send.bottom-add.bottom)<2 && field.left>=add.right && field.right<=send.left &&
              send.bottom<=innerHeight && send.bottom>=innerHeight-40;
          });
        }
        await page.getByRole('link',{name:'返回学习首页'}).click();
        await page.waitForURL('**/student/learn');
        await mobile.locator('a[aria-current=page][href="/student/learn"]').waitFor();
      } else await mobile.locator('a[aria-current=page][href="'+ai+'"]').waitFor();
    }
    await page.getByRole('button',{name:/端导航$/}).click();
    const dialog=page.getByRole('dialog');
    await dialog.waitFor();
    if(ai)await dialog.locator('a[href="'+ai+'"]').waitFor();
    await dialog.getByRole('button',{name:'退出登录'}).waitFor();
    await page.close();
  }
  stage='TA account actions';
  const ta=await loginRole(browser,baseURL,'ta',errors);
  const footer=ta.locator('.app-shell > aside > footer');
  await footer.locator(':scope > a[href="/ta/profile"]').click();
  await ta.waitForURL('**/ta/profile');
  await ta.mouse.move(400,100);
  await footer.locator(':scope > a').hover();
  await footer.getByRole('button',{name:'退出登录'}).click();
  await ta.waitForURL(baseURL+'/');
  assert.equal((await ta.request.get('/api/account')).status(),401);
  await ta.close();
  assert.deepEqual(errors,[]);
  console.log('Brand, 9 icons per role, independent AI links, compact height scrolling, keyboard, mobile drawer OK');
}).catch(e=>{
  console.error(stage,e.name,e.stack?.split('\n').find(l=>l.includes('navigation-rail-smoke.cjs')));
  process.exitCode=1;
});
