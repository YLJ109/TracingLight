// Uses only the disposable SQLite and loopback server created by desktop-smoke.
const {smoke}=require('./desktop-smoke.cjs');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const assert=require('node:assert/strict');

async function prepare(file,mode) {
  const db=new (await require('sql.js')()).Database(fs.readFileSync(file));
  try {
    db.run("UPDATE exam SET status='active',start_at=?,end_at=?,proctor_config=? WHERE id=1",[
      new Date(Date.now()-60000).toISOString(),new Date(Date.now()+3600000).toISOString(),
      JSON.stringify({require_face:false,capture_enabled:false,fullscreen_locked:mode!=='optional',max_switch:3,
        max_fullscreen_exits:3,disable_devtools:true,disable_copy:true,disable_paste:true}),
    ]);
    fs.writeFileSync(file,db.export());
  }finally{db.close();}
}
const binary=execFileSync('pwsh',['-NoProfile','-File',path.resolve(__dirname,'../desktop/build.ps1'),'-Smoke'],{encoding:'utf8'}).trim();
async function check(mode) {
await smoke(async({baseURL})=>{
  const port=new URL(baseURL).port;
  assert.notEqual(port,'5000');
  const id=randomUUID();
  const state=path.join(path.dirname(binary),id+'.txt');
  const profile=path.join(path.dirname(binary),id);
  try {
    for (const phase of mode==='restart'?['interrupted','resume']:[mode]){
      const child=spawn(binary,[],{env:{...process.env,TL_WINDOW_TEST:id,TL_EXAM_PROBE_PORT:port,TL_EXAM_CASE:phase,WEBVIEW2_USER_DATA_FOLDER:profile}});
      const timeout=setTimeout(()=>child.kill(),60000);
      try {
        const [code]=await once(child,'exit');
        const checkpoints=fs.existsSync(state)?fs.readFileSync(state,'utf8'):'no checkpoints';
        console.log(checkpoints);
        assert.equal(code,0);
        assert.match(checkpoints,phase==='interrupted'?/INTERRUPTED/:/PASS/);
      } finally { clearTimeout(timeout); }
    }
  } finally {
    fs.rmSync(state,{force:true});
    // Allow the isolated WebView renderer to release its profile before removing test data.
    await new Promise(resolve=>setTimeout(resolve,600));
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
  }
},file=>prepare(file,mode));
}
(async()=>{
  for(const mode of ['optional','manual','automatic','restart']) await check(mode);
})().catch(error=>{console.error(error.name,error.stack?.split('\n').find(line=>line.includes('windows-exam-smoke')));process.exitCode=1;});
