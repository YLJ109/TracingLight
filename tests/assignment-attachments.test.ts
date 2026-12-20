import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { closeDb, getSqlite, initDb } from '../src/storage/database/db';
import { POST } from '../src/app/api/student/assignments/upload/route';
import { GET } from '../src/app/api/assignment-attachments/[file]/route';
import { extractFilesText } from '../src/lib/file-extract';
import config from '../next.config';

test('assignment attachments stay private and follow answer ownership and the grading roster', async t => {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), 'tl-assignment-attachments-'));
  const prior = { ...process.env };
  const secret = randomBytes(32).toString('hex');
  Object.assign(process.env, { DATABASE_PATH:join(directory,'test.db'), ASSIGNMENT_ATTACHMENT_DIR:join(directory,'files'), TRACINGLIGHT_SQLITE_DRIVER:'sqljs', JWT_SECRET:secret });
  t.after(() => {
    closeDb();
    process.env = prior;
    rmSync(directory, {recursive:true, force:true});
  });
  await initDb();
  const db = getSqlite();
  db.run(`
    INSERT INTO school(id,name) VALUES (1,'School');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'College');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'Major');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'A'),(2,1,'B');
    INSERT INTO user(id,username,real_name,role,class_id,is_active) VALUES
      (1,'t1','T1','teacher',NULL,1),(2,'t2','T2','teacher',NULL,1),
      (3,'s1','S1','student',1,1),(4,'s2','S2','student',2,1),(5,'s3','S3','student',1,1);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'Course A',1,1),(2,'Course B',2,2);
    INSERT INTO knowledge_point(id,course_id,name) VALUES (1,1,'Topic');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(1,1,1,'attachment','medium','Work','Reference',10);
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
      VALUES(1,1,1,'Work','[1]','published','2020-01-01','2099-01-01');
  `);
  const auth = (id: number) => id ? {Authorization:'Bearer ' + jwt.sign({userId:id,role:id<=2?'teacher':'student'},secret)} : undefined;
  const body = new FormData();
  body.append('files',new File(['synthetic private text'],'sample.txt',{type:'text/plain'}));
  const uploaded = await POST(new NextRequest('http://localhost/api/student/assignments/upload',{method:'POST',headers:auth(3),body}));
  assert.equal(uploaded.status,200);
  const {data:[entry]} = await uploaded.json();
  const file = entry.path.split('/').pop();
  assert.match(entry.path,/^api\/assignment-attachments\/3-[a-f0-9]{32}\.txt$/);
  assert.ok(existsSync(join(directory,'files',file)));
  assert.ok(!existsSync(join('public','uploads',file)));

  const query = (id: number, key = file) => GET(
    new NextRequest('http://localhost/api/assignment-attachments/example',{headers:auth(id)}),
    {params:Promise.resolve({file:key})},
  );
  assert.equal((await query(0)).status,401);
  const owner = await query(3);
  assert.equal(owner.status,200);
  assert.equal(owner.headers.get('cache-control'),'private, no-store');
  assert.match(owner.headers.get('content-disposition') || '',/^attachment;/);
  assert.equal(await owner.text(),'synthetic private text');
  for (const id of [1,2,4,5]) assert.equal((await query(id)).status,404);
  assert.equal((await query(3,'../sample.txt')).status,404);
  assert.equal((await query(3,'1780000000000-ffffffffffffffff.txt')).status,404);

  db.run('INSERT INTO answer(assignment_id,student_id,question_id,is_submitted,student_answer) VALUES(1,3,1,1,?)',[JSON.stringify({files:[entry]})]);
  assert.equal(await (await query(1)).text(),'synthetic private text');
  for (const id of [2,4,5]) assert.equal((await query(id)).status,404);
  db.run('UPDATE user SET class_id=2 WHERE id=3');
  assert.equal((await query(1)).status,404);
  assert.match(await extractFilesText([entry],3),/synthetic private text/);
  for(const id of [undefined,4,5]) assert.doesNotMatch(await extractFilesText([entry],id),/synthetic private text/);
  const rewrites = await config.rewrites?.();
  assert.ok(rewrites && !Array.isArray(rewrites) && rewrites.beforeFiles?.some(rule =>
    rule.source==='/uploads/:legacy' && rule.destination==='/api/assignment-attachments/:legacy'));

  await t.test('approved legacy files use the same download and grading permissions', async () => {
    const uploads = join(directory,'legacy');
    const legacy = '1780000000000-ffffffffffffffff.txt';
    const payload = 'synthetic archived attachment';
    mkdirSync(uploads);
    writeFileSync(join(uploads,legacy),payload,{flag:'wx'});
    db.run('UPDATE user SET class_id=1 WHERE id=3');
    db.run('UPDATE answer SET student_answer=? WHERE student_id=3', [JSON.stringify({
      files:[entry,{name:'legacy.txt',path:'uploads/'+legacy,size:Buffer.byteLength(payload)}],
    })]);
    closeDb();
    const python = (...args:string[])=>execFileSync('python',['-B',...args],{encoding:'utf8',windowsHide:true});
    const snapshot = join(directory,'snapshot');
    const review = join(directory,'review.json');
    const candidate = join(directory,'candidate');
    const source = join(directory,'backup/tracinglight.db');
    mkdirSync(join(directory,'backup'));
    writeFileSync(source,readFileSync(join(directory,'test.db')),{flag:'wx'});
    const {manifest_sha256:digest} = JSON.parse(python('services/maintenance/upload_snapshot.py',
      'backup','--uploads',uploads,'--attachments',join(directory,'files'),'--output',snapshot));
    const command = ['services/maintenance/migrate_assignment_attachments.py','--database',source,
      '--snapshot',snapshot,'--sha256',digest];
    python(...command,'--review',review);
    const checklist = JSON.parse(readFileSync(review,'utf8'));
    assert.equal(checklist.files['uploads/'+legacy].student_id,3);
    checklist.files['uploads/'+legacy].confirmed = true;
    const approved = join(directory,'approved.json');
    writeFileSync(approved,JSON.stringify(checklist),{flag:'wx'});
    python(...command,'--approved',approved,'--output',candidate);
    process.env.DATABASE_PATH=join(candidate,'data/tracinglight.db');
    process.env.ASSIGNMENT_ATTACHMENT_DIR=join(candidate,'data/assignment-attachments');
    await initDb();
    const raw = getSqlite().exec('SELECT student_answer FROM answer WHERE student_id=3')[0].values[0][0];
    const migrated = JSON.parse(String(raw)).files[1];
    const key = migrated.path.split('/').pop();
    assert.equal((await query(0,key)).status,401);
    for (const id of [1,3]) assert.equal(await (await query(id,key)).text(),payload);
    for (const id of [2,4,5]) assert.equal((await query(id,key)).status,404);
    assert.equal((await query(3,legacy)).status,404);
    assert.equal(await (await query(1)).text(),'synthetic private text');
    assert.ok((await extractFilesText([migrated],3)).includes(payload));
    assert.ok(!(await extractFilesText([migrated],4)).includes(payload));
    getSqlite().run('UPDATE answer SET is_submitted=0 WHERE student_id=3');
    assert.equal((await query(1,key)).status,404);
    assert.equal((await query(3,key)).status,200);
  });
});
