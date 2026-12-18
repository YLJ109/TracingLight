// Never uses the workspace database. Each phase boots a private server.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { smoke } = require('./desktop-smoke.cjs');

const notices = '/api/notifications';
const assignments = '/api/student/assignments';
const snapshots = '/api/admin/snapshots';
let stage = 'setup';

async function get(page, url) {
  const response = await page.request.get(url);
  assert.equal(response.status(), 200);
  return response.json();
}

async function send(page, url, data) {
  const response = await page.request.post(url, {data});
  assert.equal(response.status(), 200);
  return response.json();
}

async function users({browser, baseURL, loginRole}) {
  const errors = [];
  const [admin, student] = await Promise.all(['admin','student'].map(role =>
    loginRole(browser, baseURL, role, errors)));
  return { admin, student, errors };
}

async function scores(student) {
  const {data} = await get(student, assignments);
  assert.ok(data.some(item => item.grades_published && Number.isFinite(item.my_score)));
  assert.ok(data.every(item => item.grades_published || item.my_score === undefined));
  return data.map(({id, status, my_score}) => [id, status, my_score]).sort((a,b) => a[0]-b[0]);
}

async function run() {
  const {copy, rollback, expected, unread} = await smoke(async harness => {
    const {admin, student, errors} = await users(harness);
    stage = 'private accounts';
    assert.equal((await student.request.get(snapshots)).status(),403);
    const [initial, adminInbox, expected] = await Promise.all([
      get(student, notices), get(admin, notices), scores(student),
    ]);
    assert.notEqual(initial.viewerId, adminInbox.viewerId);
    const target = initial.data.find(row => !row.read);
    assert.ok(target && initial.unread > 1);
    stage = 'concurrent read and idempotent update';
    const start = performance.now();
    const operations = Array.from({length:24}, async (_,i) => {
      if (i % 4 === 0) {
        await send(student, notices, {id:target.id, viewerId:initial.viewerId});
      } else if (i % 4 === 1) {
        assert.deepEqual(await scores(student), expected);
      } else {
        const isAdmin = i % 4 === 2;
        const state = await get(isAdmin ? admin : student, notices);
        assert.equal(state.viewerId, isAdmin ? adminInbox.viewerId : initial.viewerId);
      }
    });
    await Promise.all(operations);
    const {unread} = await get(student, notices);
    assert.equal(unread, initial.unread - 1);
    console.log('24 concurrent local requests OK, elapsed ms', Math.round(performance.now()-start));
    stage = 'snapshot and subsequent change';
    const {id} = await send(admin, snapshots, {action:'backup'});
    await send(student, notices, {all:true, viewerId:initial.viewerId});
    assert.equal((await get(student, notices)).unread,0);
    const {id:rollbackId} = await send(admin, snapshots, {action:'backup'});
    const {copy:rollbackCopy} = await send(admin, snapshots, {action:'restore', id:rollbackId});
    const {copy} = await send(admin, snapshots, {action:'restore', id});
    assert.match(copy, /^restored-[a-f0-9-]+\.db$/);
    assert.equal((await get(student, notices)).unread,0);
    assert.deepEqual(errors, []);
    return {
      copy:fs.readFileSync(path.join(harness.backupDir,copy)),
      rollback:fs.readFileSync(path.join(harness.backupDir,rollbackCopy)),
      expected, unread,
    };
  });
  stage = 'fresh boot from copy';
  await smoke(async harness => {
    const {admin, student, errors} = await users(harness);
    assert.deepEqual(await scores(student), expected);
    assert.equal((await get(student, notices)).unread, unread);
    assert.equal((await get(admin, snapshots)).items.length, 0);
    await student.goto('/student/notifications');
    await student.getByText('欢迎使用溯光',{exact:true}).waitFor();
    assert.deepEqual(errors, []);
    console.log('Restored private copy booted with matching accounts, assignment scores and snapshot-time unread count');
  }, copy);
  stage = 'return to the pre-cutover state';
  await smoke(async harness => {
    const {student, errors} = await users(harness);
    assert.deepEqual(await scores(student), expected);
    assert.equal((await get(student, notices)).unread, 0);
    assert.deepEqual(errors, []);
    console.log('Rollback copy booted with the pre-cutover unread count and matching scores');
  }, rollback);
}

run().catch(error => {
  console.error(stage, error.name, error.stack?.split('\n').find(line => line.includes('recovery-smoke.cjs')));
  process.exitCode = 1;
});
