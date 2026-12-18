// Only the time window and camera/fullscreen requirements are adjusted on the private copy.
// Questions, point allocations, enrollments and ordering are entirely from the generated seed.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {smoke} = require('./desktop-smoke.cjs');
const lengths = new Map();

async function prepare(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(file));
  try {
    for (const [id,raw] of db.exec('SELECT id,question_ids FROM exam WHERE id IN (1,5)')[0].values) {
      lengths.set(id,JSON.parse(raw).length);
    }
    db.run("UPDATE exam SET status='active',start_at=?,end_at=?,proctor_config=? WHERE id IN (1,5)",
      [new Date(Date.now()-60000).toISOString(),new Date(Date.now()+7200000).toISOString(),
        JSON.stringify({require_face:false,fullscreen_locked:false,max_switch:20})]);
    fs.writeFileSync(file,db.export());
  } finally { db.close(); }
}

let stage='login';
smoke(async({browser,baseURL,loginRole})=>{
  const errors=[];
  for (const [id,min,max] of [[1,20,30],[5,50,60]]) {
    const page=await loginRole(browser,baseURL,'student',errors);
    const count=lengths.get(id);
    assert.ok(count>=min && count<=max);
    stage='open '+id;
    const url='/student/exams/'+id;
    const opened=await page.request.post('/api'+url+'/start',{data:{}});
    assert.equal(opened.status(),200);
    await page.goto(url+'/take');
    const first=page.locator('[id^=exam-q-] button[aria-pressed]').first();
    await first.click();
    await page.getByText(/^已保存 /).first().waitFor();
    await page.reload();
    await first.waitFor();
    assert.equal(await first.getAttribute('aria-pressed'),'true');
    stage='mobile jump '+id;
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('button',{name:'答题卡',exact:true}).first().click();
    const dialog=page.getByRole('dialog');
    await dialog.getByRole('button',{name:new RegExp('第 '+count+' 题，未答')}).click();
    await dialog.waitFor({state:'hidden'});
    await page.locator('[id^=exam-q-]').nth(count-1).getByText('当前',{exact:true}).waitFor();
    assert.equal(await page.locator('aside nav,nav[aria-label="快捷导航"]').count(),0);
    await page.close();
    console.log('Seeded exam',id,'length',count,'autosave, reload and last question OK');
  }
  assert.deepEqual(errors,[]);
},prepare).catch(error=>{
  console.error(stage,error.name,error.stack?.split('\n').find(s=>s.includes('seed-papers-smoke')));
  process.exitCode=1;
});
