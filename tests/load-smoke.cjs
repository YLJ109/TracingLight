// Local demo workload only. Run node --import tsx tests/load-smoke.cjs after building.
const assert = require('node:assert/strict');
const { smoke } = require('./desktop-smoke.cjs');
const { DEMO_STUDENTS, demoPassword } = require('../src/lib/demo-accounts.ts');

// The second seed class intentionally has no assigned courses. Derive the expected
// roster independently from the private database rather than trusting the first API result.
const classes = new Map();
async function prepare(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(require('node:fs').readFileSync(file));
  try {
    const rows = db.exec(`SELECT DISTINCT u.class_id, a.course_id FROM user u
      LEFT JOIN course c ON c.class_id=u.class_id
      LEFT JOIN assignment a ON a.course_id=c.id AND a.status!='draft'
      WHERE u.role='student'`)[0].values;
    for (const [classId, course] of rows) {
      if (!classes.has(classId)) classes.set(classId,new Set());
      if (course !== null) classes.get(classId).add(course);
    }
    assert.equal(classes.size,2);
    assert.ok([...classes.values()].some(set => set.size>0));
  } finally { db.close(); }
}

let phase = 'setup';
smoke(async ({baseURL}) => {
  assert.equal(new URL(baseURL).hostname, '127.0.0.1');
  phase = 'demo sessions';
  const sessions = [];
  for (const {username} of DEMO_STUDENTS) {
    const response = await fetch(baseURL + '/api/auth/login', {
      method:'POST', headers:{'Content-Type':'application/json'}, redirect:'error',
      body:JSON.stringify({username,password:demoPassword(username)}),
    });
    assert.equal(response.status, 200);
    const {user} = await response.json();
    assert.equal(user.role, 'student');
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    sessions.push({cookie, id:user.id, classId:user.class_id});
  }
  assert.equal(new Set(sessions.map(s => s.id)).size, 20);
  const times = [];
  async function request(session, endpoint, body) {
    const start = performance.now();
    const response = await fetch(baseURL + '/api/' + endpoint, {
      headers:{cookie:session.cookie,'Content-Type':'application/json'},
      redirect:'error', method:body?'POST':'GET',
      body:body && JSON.stringify(body), signal:AbortSignal.timeout(15000),
    });
    assert.equal(response.status,200);
    const result = await response.json();
    assert.ok(result.success);
    times.push(performance.now()-start);
    return result;
  }
  phase = 'baseline ownership';
  for (const session of sessions) {
    const {data} = await request(session, 'student/assignments');
    const courses = new Set(data.map(row=>row.course_id));
    assert.deepEqual(courses,classes.get(session.classId));
  }
  assert.equal(classes.size,2);
  const [first, second] = classes.values();
  assert.ok([...first].every(id => !second.has(id)));
  times.length = 0;
  phase = 'mixed sessions';
  const started = performance.now();
  for (let wave=0; wave<5; wave++) {
    await Promise.all(sessions.flatMap(session => [
      request(session,'student/assignments').then(({data}) => {
        assert.deepEqual(new Set(data.map(row=>row.course_id)), classes.get(session.classId));
      }),
      request(session,'notifications').then(result=>assert.equal(result.viewerId,session.id)),
      request(session,'notifications?pageSize=1').then(result=>assert.ok(result.data.length<=1 && result.viewerId===session.id)),
      request(session,'student/announcements').then(result=>assert.equal(result.viewerId,session.id)),
      request(session,'notifications',{viewerId:session.id,all:true}),
    ]));
  }
  times.sort((a,b)=>a-b);
  assert.equal(times.length,500);
  const stats = { sessions:sessions.length, waves:5, perWave:100, requests:times.length,
    elapsedMs:Math.round(performance.now()-started), p95Ms:Math.round(times[Math.ceil(times.length*0.95)-1]) };
  phase = 'read after writes';
  await Promise.all(sessions.map(async session=>assert.equal((await request(session,'notifications')).unread,0)));
  console.log('Local isolated mixed workload passed', stats);
},prepare).catch(error => {
  console.error(phase,error.name,error.stack?.split('\n').find(line=>line.includes('load-smoke.cjs')));
  process.exitCode=1;
});
