const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.TL_BASE_URL || 'http://127.0.0.1:5000';
async function checkPreviewPosition(attachment) {
 const panel=attachment.locator('[aria-busy="false"]').first();
 await panel.evaluate(el=>{
  const surface=el.closest('.page-surface');
  const bounds=surface.getBoundingClientRect();
  const rect=el.getBoundingClientRect();
  if(rect.top<bounds.top-1 || rect.bottom>bounds.bottom+1) throw new Error('Attachment viewport is clipped by the outer page');
  if(el.scrollTop!==0 || el.scrollLeft!==0) throw new Error('Preview should start at the beginning');
 });
}
const {TL_LAB_TEST_USERNAME:username,TL_LAB_TEST_PASSWORD:password,TL_LAB_TEST_ASSIGNMENT_ID:assignmentId}=process.env;
assert.ok(username&&password&&/^\d+$/.test(assignmentId||''),'Set TL_LAB_TEST_USERNAME, TL_LAB_TEST_PASSWORD and TL_LAB_TEST_ASSIGNMENT_ID for a pending lab with a two-page PDF and a Word template.');
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try {
  for(const width of [1920,390]){
   const context=await b.newContext({viewport:{width,height:945},acceptDownloads:true,reducedMotion:'reduce'});
   const login=await context.request.post(base+'/api/auth/login',{data:{username,password}});
   assert.equal(login.status(),200);
   const {user}=await login.json();
   await context.addInitScript(u=>localStorage.setItem('tracinglight_user',JSON.stringify(u)),user);
   const page=await context.newPage();
   await page.goto(base+'/student/assignments/'+assignmentId);
   const materials=page.locator('section').filter({has:page.getByRole('heading',{name:'实验材料',exact:true})}).filter({has:page.getByRole('link',{name:'下载 Word 模板'})}).last();
   await materials.waitFor();
   assert.equal(await materials.locator('a[download]').count(),2);
   const pdf=materials.locator('li').filter({hasText:'.pdf'});
   const doc=materials.locator('li').filter({hasText:'.docx'});
   const download=page.waitForEvent('download');
   await doc.getByRole('link',{name:'下载 Word 模板'}).click();
   assert.match((await download).suggestedFilename(),/\.docx$/);
   await pdf.getByRole('button',{name:'预览',exact:true}).click();
   await pdf.getByRole('img',{name:/实验指导书/}).waitFor();
   await checkPreviewPosition(pdf);
   await pdf.getByRole('button',{name:'下一页',exact:true}).click();
   await pdf.getByRole('img',{name:/第 2 页/}).waitFor();
   await pdf.getByRole('button',{name:'结构化阅读'}).click();
   await pdf.locator('h4').first().waitFor({timeout:8000});
   await doc.getByRole('button',{name:'预览',exact:true}).click();
   assert.equal(await materials.getByRole('button',{name:'收起',exact:true}).count(),1);
   const wordPage=doc.locator('.tl-docx-host section').first();
   await wordPage.waitFor();
   await checkPreviewPosition(doc);
   await doc.locator('[aria-busy="false"]').first().evaluate(el=>el.scrollTop=el.scrollHeight);
   await page.evaluate(()=>{document.querySelector('.page-surface').scrollTop=999999;window.scrollTo(0,999999)});
   const dims=await page.evaluate(()=>[document.documentElement.scrollHeight,innerHeight,document.documentElement.scrollWidth,innerWidth]);
   assert.deepEqual(dims,[945,945,width,width]);
   await page.getByRole('button',{name:'提交实验报告',exact:true}).scrollIntoViewIfNeeded();
   await doc.getByRole('button',{name:'结构化阅读'}).click();
   await doc.locator('h4').first().waitFor({timeout:8000});
   await checkPreviewPosition(doc);
   console.log(width+'px: PDF and Word previews, structured reading, one expanded file, no outer overflow.');
   await context.close();
  }
 } finally {await b.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
