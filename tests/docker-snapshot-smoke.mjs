import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { demoOfRole, demoPassword } from '../src/lib/demo-accounts.ts';

assert.equal(process.env.TL_CONTAINER_SNAPSHOT_TEST, '1', 'Run only against an isolated demo container.');
const port=process.env.PORT??'5000';
const admin=demoOfRole('admin');
const base='http://127.0.0.1:'+port;
const login=await fetch(base+'/api/auth/login',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({username:admin.username,password:demoPassword(admin.username)}),
});
assert.equal(login.status,200);
const cookie=login.headers.get('set-cookie')?.split(';')[0];
assert.ok(cookie);
const attachments=process.env.ASSIGNMENT_ATTACHMENT_DIR??'data/assignment-attachments';
const uploads=process.env.TL_PUBLIC_UPLOAD_DIR??'public/uploads';
const snapshotPath=process.env.TRACINGLIGHT_BACKUP_DIR??'data/backups';
const name='container-backup-fixture.txt';
const request=(body)=>fetch(base+'/api/admin/snapshots',{
  method:'POST',headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify(body),
});
await mkdir(uploads,{recursive:true});
assert.ok((await readdir(attachments)).some(file=>file.endsWith('.docx')), 'Demo seed produces Word reports');
const markers=[join(attachments,name),join(uploads,name)];
const created=[];
try {
  for (const [index,file] of markers.entries()) {
    await writeFile(file,'fixture '+index,{flag:'wx'});
    created.push(file);
  }
  const snapshot=await request({action:'backup'});
  assert.equal(snapshot.status,200);
  const {id}=await snapshot.json();
  const restored=await request({action:'restore',id});
  assert.equal(restored.status,200);
  const {copy}=await restored.json();
  const recovered=join(snapshotPath,copy.replace(/\.db$/,'.files'));
  assert.equal(await readFile(join(recovered,'data/assignment-attachments',name),'utf8'),'fixture 0');
  assert.equal(await readFile(join(recovered,'public/uploads',name),'utf8'),'fixture 1');
  assert.equal((await readFile(join(snapshotPath,copy))).subarray(0,15).toString(),'SQLite format 3');
  console.log('Container web backup and isolated restore verified with a database and both file roots.');
} finally {
  await Promise.all(created.map(file=>unlink(file)));
}
