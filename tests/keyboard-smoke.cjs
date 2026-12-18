// Isolated browser session. Never submit a question or invoke a model.
const assert=require('node:assert/strict');
const {smoke}=require('./desktop-smoke.cjs');

let stage='login';
smoke(async({browser,baseURL,loginRole})=>{
  const errors=[];
  const page=await loginRole(browser,baseURL,'student',errors);
  await page.setViewportSize({width:390,height:780});
  await page.goto('/student/assistant');
  const target=page.locator('textarea').first();
  const panel=page.locator('[data-keyboard]');
  const button=name=>panel.getByRole('button',{name,exact:true});
  const press=async key=>panel.locator('[data-key="'+key+'"]').first().click();
  stage='Chinese composition';
  await target.fill('abc');
  await target.selectText();
  await button('打开辅助键盘').click();
  for(const key of 'nihao')await press(key);
  await button('你好').first().click();
  assert.equal(await target.inputValue(),'你好');
  stage='English input and grapheme deletion';
  await button('输入语言').click();
  await button('English').click();
  await press('q');
  assert.equal(await target.inputValue(),'你好q');
  await target.fill('B👩🏽‍💻');
  await button('退格').click();
  assert.equal(await target.inputValue(),'B');
  await button('换行').click();
  assert.equal(await target.inputValue(),'B\n');
  assert.ok(await target.evaluate(el=>document.activeElement===el));
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:680});
    await page.waitForFunction(()=>{
      const el=document.querySelector('[data-keyboard]');
      const rect=el.getBoundingClientRect();
      return rect.right<=innerWidth && rect.bottom<=innerHeight && el.scrollWidth<=el.clientWidth+1;
    });
  }
  stage='privacy and modal controls';
  await button('收起键盘').click();
  assert.equal(await target.getAttribute('inputmode'),null);
  await page.evaluate(()=>{
    const dialog=document.createElement('dialog');
    dialog.innerHTML='<input name="token"><input autocomplete="one-time-code"><input maxlength="2" name="topic"><div contenteditable="true">ab</div>';
    document.body.append(dialog);
    dialog.showModal();
  });
  for(const selector of ['input[name=token]','input[autocomplete=one-time-code]']){
    await page.locator(selector).focus();
    await panel.waitFor({state:'detached'});
  }
  const field=page.locator('input[name=topic]');
  await field.fill('xy');
  await button('打开辅助键盘').click();
  await press('a');
  assert.equal(await field.inputValue(),'xy');
  await button('退格').click();
  await press('a');
  assert.equal(await field.inputValue(),'xa');
  const rich=page.locator('dialog [contenteditable=true]');
  await rich.focus();
  await rich.selectText();
  await press('b');
  assert.equal(await rich.textContent(),'b');
  await page.keyboard.press('Escape');
  await button('打开辅助键盘').waitFor();
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Auxiliary keyboard input, IME, language switching, selection, graphemes, modal and private fields OK');
}).catch(error=>{
  console.error(stage,error.name,error.stack?.split('\n').find(line=>line.includes('keyboard-smoke.cjs')));
  process.exitCode=1;
});
