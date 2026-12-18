// Exercise the compiled Next.js router without a browser or a TCP connection.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { IncomingMessage } = require('node:http');
const { Socket } = require('node:net');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');

async function smoke() {
  assert.ok(fs.existsSync('.next/BUILD_ID'), 'Build the project first');
  fs.mkdirSync('data/cache', { recursive: true });
  const dir = fs.mkdtempSync(path.resolve('data/cache/production-'));
  Object.assign(process.env, {
    NODE_ENV: 'production', TRACINGLIGHT_BACKUP_DIR:path.join(dir,'backups'), DATABASE_PATH: path.join(dir,'test.db'),
    JWT_SECRET: randomBytes(32).toString('hex'), COOKIE_SECURE: 'false', TL_ENABLE_DEMO_LOGIN: 'true',
    TRACINGLIGHT_SQLITE_DRIVER: 'sqljs', AI_PROVIDER:'legacy',DEEPSEEK_API_KEY:'',ZHIPU_API_KEY: '', AI_EXECUTION_MODE: 'direct'
  });
  let app;
  try {
    execFileSync(process.execPath, ['--import','tsx','src/storage/database/seed.ts'], { stdio:'pipe' });
    const { demoOfRole, demoPassword, DEMO_COUNTS } = require('../src/lib/demo-accounts.ts');
    const { MockedResponse } = require('next/dist/server/lib/mock-request');
    app = require('next')({ dev:false, hostname:'127.0.0.1', port:5000 });
    await app.prepare();
    const handle = app.getRequestHandler();
    const { initDb } = require('../src/storage/database/db.ts');
    await initDb();
    async function send(url, cookie='', payload) {
      const chunks = [];
      const body = payload && Buffer.from(JSON.stringify(payload));
      const req = new IncomingMessage(new Socket());
      req.url = url;
      req.method = body ? 'POST' : 'GET';
      req.headers = { host:'127.0.0.1:5000', referer:'http://127.0.0.1:5000/', cookie, ...(body && {
        'content-type':'application/json', 'content-length': String(body.length)
      }) };
      if (body) req.push(body);
      req.complete = true;
      req.push(null);
      const res = new MockedResponse({
        resWriter(chunk) { chunks.push(Buffer.from(chunk)); return true; }
      });
      let timer;
      try {
        await Promise.race([handle(req,res), new Promise((_,reject) => {
          timer = setTimeout(() => reject(new Error('Timeout ' + url)),15000);
        })]);
      } finally { clearTimeout(timer); }
      const text = Buffer.concat(chunks).toString();
      console.log(url, res.statusCode, text.length);
      return { status:res.statusCode, text, cookie:String(res.getHeader('set-cookie') || '').split(';')[0] };
    }
    const home = await send('/');
    assert.equal(home.status,200);
    assert.match(home.text,/登录/);
    assert.equal((await send('/api/admin/users')).status,401);
    const cookies = {};
    for (const [role,page,api] of [['student','/student/overview','student/exams'],['teacher','/teacher','teacher/assignments'],['assistant','/ta','ta'],['admin','/admin/dashboard','admin/users']]) {
      const {username}=demoOfRole(role);
      const login = await send('/api/auth/login','',{username,password:demoPassword(username)});
      assert.equal(login.status,200);
      assert.equal(JSON.parse(login.text).user.role,role);
      assert.ok(login.cookie.startsWith('tracinglight_token='));
      cookies[role] = login.cookie;
      const screen = await send(page,login.cookie);
      assert.equal(screen.status,200);
      assert.ok(screen.text.includes('<html') && !screen.text.includes('__next_error__'));
      const response = await send('/api/'+api,login.cookie);
      assert.equal(response.status,200);
      const result = JSON.parse(response.text);
      if (role === 'student') assert.equal(result.exams.length,8);
      if (role === 'teacher') assert.equal(result.data.length,12);
      if (role === 'assistant') assert.deepEqual(result.courses.map(c=>c.id),[1,2]);
      if (role === 'admin') assert.equal(result.data.length,DEMO_COUNTS.total);
      const denied = await send(role === 'admin' ? '/api/student/exams' : '/api/admin/users',login.cookie);
      assert.equal(denied.status,403);
    }
    for (const view of ['stats', 'organization', 'courses']) {
      const url = '/api/admin/overview' + (view === 'stats' ? '' : '?view=' + view);
      const result = await send(url, cookies.admin);
      assert.equal(result.status, 200);
      const { data } = JSON.parse(result.text);
      assert.deepEqual(Object.keys(data), [view]);
      if (view === 'stats') assert.equal(data.stats.totalUsers, DEMO_COUNTS.total);
      if (view === 'organization') assert.ok(data.organization.classes.length);
      if (view === 'courses') assert.ok(data.courses.some(c => c.teacher && c.name));
      assert.ok([401,403].includes((await send(url,cookies.teacher)).status));
    }
    for (const url of ['/admin/users','/admin/courses','/admin/logs','/admin/organization']) {
      const page = await send(url,cookies.admin);
      assert.equal(page.status,200);
      assert.ok(!page.text.includes('__next_error__'));
    }
    assert.equal((await send('/api/admin/users',cookies.admin,
      {action:'create',role:'student',username:'no-password',real_name:'回归测试'})).status,400);
    const orgUrl='/api/admin/overview?view=organization';
    const school={kind:'schools',action:'save',name:'测试学院'};
    const orgSubmit=body=>send(orgUrl,cookies.admin,body);
    assert.equal((await send(orgUrl,cookies.teacher,school)).status,403);
    const newId=JSON.parse((await orgSubmit(school)).text).id;
    assert.ok(newId);
    assert.equal((await orgSubmit(school)).status,409);
    assert.equal((await orgSubmit({...school,id:newId,name:'学院修改'})).status,200);
    const child={kind:'colleges',action:'save',name:'子学院',parent:newId};
    const childId=JSON.parse((await orgSubmit(child)).text).id;
    assert.ok(childId);
    const remove={...school,action:'delete',name:'学院修改',id:newId};
    assert.equal((await orgSubmit(remove)).status,409);
    assert.equal((await orgSubmit({...child,action:'delete',id:childId})).status,200);
    assert.equal((await orgSubmit(remove)).status,200);
    const batch={action:'import',class_id:null,rows:[{username:'batch-student',real_name:'导入测试',password:randomBytes(12).toString('hex')}]};
    const usersUrl='/api/admin/users';
    assert.equal((await send(usersUrl,cookies.admin,{...batch,rows:[...batch.rows,...batch.rows]})).status,400);
    assert.equal((await send(usersUrl,cookies.admin,batch)).status,200);
    const imported=JSON.parse((await send(usersUrl,cookies.admin)).text).data.find(u=>u.username==='batch-student');
    const assign={action:'assign_class',class_id:1,previous:null,user_id:imported.id};
    assert.equal((await send(usersUrl,cookies.admin,assign)).status,200);
    assert.equal((await send(usersUrl,cookies.admin,assign)).status,400);
    const exported=await send('/api/admin/logs?format=csv&action=assign_class',cookies.admin);
    assert.match(exported.text,/assign_class/);
    assert.ok(!exported.text.includes('organization_save'));
    assert.equal((await send('/api/teacher/students?course_id=999999',cookies.teacher)).status,403);
    assert.equal((await send('/api/ai/report',cookies.teacher,{class_id:999999})).status,403);
    const catalog='/api/admin/overview?view=courses';
    const choices=JSON.parse((await send(catalog,cookies.admin)).text);
    const courseInput={action:'create',name:'课程审核测试',teacherId:choices.teachers[0].id,classId:1,description:'',semester:'秋'};
    assert.equal((await send(catalog,cookies.teacher,courseInput)).status,403);
    const courseId=JSON.parse((await send(catalog,cookies.admin,courseInput)).text).id;
    assert.ok(courseId);
    const visible=async()=>JSON.parse((await send('/api/student/courses',cookies.student)).text).data.some(c=>c.id===courseId);
    assert.equal(await visible(),false);
    let previous='pending';
    for (const state of ['published','offline','archived']) {
      assert.equal((await send(catalog,cookies.admin,{action:'transition',id:courseId,previous,state})).status,200);
      assert.equal(await visible(),state==='published');
      previous=state;
    }
    const config='/api/admin/config';
    assert.equal((await send(config,cookies.admin,{key:'rate_input',value:'-1'})).status,400);
    const testNotice=await send(config,cookies.admin,{key:'notify_test',value:'on'});
    assert.ok(JSON.parse(testNotice.text).id);
    assert.match((await send('/api/notifications',cookies.admin)).text,/站内通知测试/);
    const usage=await send('/api/admin/overview?view=usage',cookies.admin);
    assert.ok(JSON.parse(usage.text).bytes>0);
    const graph='/api/teacher/knowledge-points?course_id=';
    assert.equal((await send(graph+'1',cookies.teacher)).status,200);
    assert.equal((await send(graph+'999999',cookies.teacher)).status,403);
    const snapshotUrl='/api/admin/snapshots';
    assert.equal((await send(snapshotUrl,cookies.student)).status,403);
    const snapshot=await send(snapshotUrl,cookies.admin,{action:'backup'});
    assert.equal(snapshot.status,200);
    const snapshotId=JSON.parse(snapshot.text).id;
    const restore=await send(snapshotUrl,cookies.admin,{action:'restore',id:snapshotId});
    assert.equal(restore.status,200);
    const restored=path.join(dir,'backups',JSON.parse(restore.text).copy);
    assert.ok(fs.readFileSync(restored).equals(fs.readFileSync(path.join(dir,'backups',snapshotId,'tracinglight.db'))));
    assert.equal((await send(snapshotUrl,cookies.admin,{action:'download',id:snapshotId})).status,200);
    assert.equal((await send(snapshotUrl,cookies.admin,{action:'restore',id:'invalid'})).status,409);
    const logout = await send('/api/auth/logout',cookies.admin,{});
    assert.equal(logout.cookie, 'tracinglight_token=');
    assert.equal((await send('/api/admin/users',logout.cookie)).status,401);
    for (const url of ['/teacher/courses','/teacher/courses/1','/student/courses','/student/attendance']) {
      const page = await send(url,url.startsWith('/teacher') ? cookies.teacher : cookies.student);
      assert.equal(page.status,200);
      assert.ok(!page.text.includes('__next_error__'));
    }
    const url = '/api/attendance?course_id=1';
    const start = await send(url,cookies.teacher,{action:'start',courseId:1,minutes:5,coded:true});
    assert.equal(start.status,200);
    const sessionId = JSON.parse(start.text).id;
    const current = async role => JSON.parse((await send(url,cookies[role])).text).sessions[0];
    assert.equal((await send(url+'&qr='+sessionId,cookies.student)).status,403);
    if (fs.existsSync('.venv/Scripts/python.exe'))
      assert.equal((await send(url+'&qr='+sessionId,cookies.teacher)).status,200);
    const round = await current('teacher');
    assert.equal(round.members.length,11);
    assert.ok(round.members.some(m=>m.id===imported.id));
    assert.equal((await current('student')).code,undefined);
    assert.equal((await send(url,cookies.student,{action:'sign',sessionId,code:round.code})).status,200);
    assert.equal((await current('teacher')).members.filter(m=>m.signedAt).length,1);
    assert.equal((await send(url,cookies.teacher,{action:'end',sessionId})).status,200);
    assert.equal((await current('teacher')).code,null);
    const original = await current('student');
    const person = (await current('teacher')).members.find(m=>m.signedAt);
    const edit = {action:'correct',sessionId,studentId:person.id,status:'leave',revision:0};
    assert.equal((await send(url,cookies.student,edit)).status,403);
    assert.equal((await send(url,cookies.teacher,edit)).status,200);
    const leave = await current('student');
    assert.equal(leave.correction,'leave');
    assert.equal(leave.signedAt,null);
    assert.equal((await send(url,cookies.teacher,{...edit,status:'absent'})).status,409);
    assert.equal((await send(url,cookies.teacher,{...edit,status:'original',revision:leave.revision})).status,200);
    assert.equal((await current('student')).signedAt,original.signedAt);
    assert.equal((await send(url+'&page=0',cookies.teacher)).status,400);
    assert.equal(JSON.parse((await send(url+'&page=2',cookies.teacher)).text).sessions.length,0);
    const location={lat:30,lng:120,accuracy:20};
    const geo=await send(url,cookies.teacher,{action:'start',courseId:1,minutes:5,coded:false,location});
    const geoId=JSON.parse(geo.text).id;
    const sign={action:'sign',sessionId:geoId};
    assert.equal((await current('student')).located,true);
    assert.equal((await send(url,cookies.student,sign)).status,403);
    assert.equal((await send(url,cookies.student,{...sign,location:{...location,lat:31}})).status,403);
    assert.equal((await send(url,cookies.student,{...sign,location})).status,200);
    assert.equal((await send(url,cookies.teacher,{action:'end',sessionId:geoId})).status,200);
    const live='/api/classroom?course_id=1';
    const launch=await send(live,cookies.teacher,{action:'create',kind:'quiz',courseId:1,
      minutes:5,title:'课堂小测',options:['一','二'],answer:1});
    assert.equal(launch.status,200);
    const {id}=JSON.parse(launch.text);
    const studentView=async()=>JSON.parse((await send(live,cookies.student)).text).activities[0];
    assert.equal((await studentView()).answer,null);
    assert.equal((await send(live,cookies.student,{action:'respond',id,value:'1'})).status,200);
    assert.equal((await send(live,cookies.teacher,{action:'end',id})).status,200);
    assert.equal((await studentView()).answer,null);
    assert.equal((await send(live,cookies.teacher,{action:'publish',id})).status,200);
    const reviewed=await studentView();
    assert.equal(reviewed.answer,1);
    const award={action:'award',id,studentId:reviewed.members[0].studentId};
    assert.equal((await send(live,cookies.teacher,award)).status,200);
    assert.equal((await send(live,cookies.teacher,award)).status,200);
    assert.equal((await studentView()).members[0].points,1);
    const revoke={...award,action:'revoke'};
    assert.equal((await send(live,cookies.teacher,revoke)).status,200);
    assert.equal((await send(live,cookies.teacher,revoke)).status,200);
    assert.equal((await studentView()).members[0].points,0);
    assert.equal((await send(live,cookies.teacher,award)).status,409);
    const poll=await send(live,cookies.teacher,{action:'create',kind:'survey',courseId:1,
      minutes:5,title:'课堂反馈',survey:['节奏|快|慢','*内容|理论|实践']});
    assert.equal(poll.status,200);
    const surveyId=JSON.parse(poll.text).id;
    const answer={action:'respond',id:surveyId,value:'0;0,1'};
    assert.equal((await send(live,cookies.student,{...answer,value:'0,1;1'})).status,400);
    assert.equal((await send(live,cookies.student,answer)).status,200);
    assert.equal((await send(live,cookies.teacher,{...award,id:surveyId,amount:4})).status,200);
    assert.equal((await studentView()).members[0].points,4);
    await send(live,cookies.teacher,{action:'end',id:surveyId});
    const teamRound=await send(live,cookies.teacher,{action:'create',kind:'group',courseId:1,title:'分组',minutes:5,teams:2});
    const teamId=JSON.parse(teamRound.text).id;
    const team=(await studentView()).members[0].team;
    const file={filename:'test.txt',payload:Buffer.from('fixture').toString('base64')};
    assert.equal((await send(live,cookies.student,{action:'respond',id:teamId,value:'提交',file})).status,200);
    const download='/api/classroom?file='+teamId+'&team=';
    assert.equal((await send(download+team,cookies.teacher)).text,'fixture');
    assert.equal((await send(download+team,cookies.student)).text,'fixture');
    assert.equal((await send(download+(3-team),cookies.student)).status,403);
  } finally {
    await app?.close();
    if (globalThis.__TL_SQLJS_PATH === process.env.DATABASE_PATH) require('../src/storage/database/db.ts').closeDb();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
smoke().then(()=>process.exit(0), error=>{ console.error(error.name, error.stack?.split('\n').find(line=>line.includes('production-smoke'))); process.exit(1); });
