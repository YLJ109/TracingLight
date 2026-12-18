const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { smoke } = require('./desktop-smoke.cjs');

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-private-files-'));
const legacy = 'tl-fixture-' + randomUUID() + '.txt';
const legacyPath = path.join('public', 'uploads', legacy);
const payload = 'TracingLight synthetic attachment fixture';

async function run() {
  process.env.ASSIGNMENT_ATTACHMENT_DIR = storage;
  fs.mkdirSync(path.dirname(legacyPath), { recursive: true });
  fs.writeFileSync(legacyPath, payload, { flag: 'wx' });
  await smoke(async ({ browser, baseURL, loginRole }) => {
    const errors = [];
    const student = await loginRole(browser, baseURL, 'student', errors);
    const teacher = await loginRole(browser, baseURL, 'teacher', errors);
    const upload = await student.request.post('/api/student/assignments/upload', {
      multipart: { files: { name:'fixture.txt', mimeType:'text/plain', buffer:Buffer.from(payload) } },
    });
    assert.equal(upload.status(), 200);
    const { data } = await upload.json();
    const url = '/' + data[0].path;
    assert.match(url, /^\/api\/assignment-attachments\//);
    const owned = await student.request.get(url);
    assert.equal(owned.status(), 200);
    assert.equal(await owned.text(), payload);
    assert.match(owned.headers()['content-disposition'], /^attachment;/);
    assert.equal(owned.headers()['cache-control'], 'private, no-store');
    assert.equal((await teacher.request.get(url)).status(), 404);
    assert.equal((await fetch(baseURL + url)).status, 401);
    assert.equal((await student.request.get('/uploads/' + legacy)).status(), 404);
    assert.equal((await fetch(baseURL + '/uploads/' + legacy)).status, 401);
    assert.deepEqual(errors, []);
  });
  console.log('Private upload, owner download, unsigned and unsubmitted teacher denial, legacy URL blocking passed');
}

run().catch(error => {
  console.error(error.name, error.stack?.split('\n').find(line => line.includes('private-attachment-smoke')));
  process.exitCode = 1;
}).finally(() => {
  fs.rmSync(legacyPath, { force: true });
  fs.rmSync(storage, { recursive: true, force: true });
});
