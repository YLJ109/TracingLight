import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { closeDb, getDb, getSqlite, initDb } from '../src/storage/database/db';
import { examAttempt, examGrading, examProctorEvent } from '../src/storage/database/shared/schema';
import { POST as report } from '../src/app/api/student/exams/[id]/proctor/route';
import { POST as save } from '../src/app/api/student/exams/[id]/answer/route';
import { POST as recordDetection } from '../src/app/api/student/exams/[id]/face-verify/route';
import { examDeviceSupport } from '../src/features/exams/device-support';

const folder = mkdtempSync(join(tmpdir(), 'tl-proctor-'));
const secret = randomUUID();
before(async () => {
  Object.assign(process.env, {
    JWT_SECRET: secret, DATABASE_PATH: join(folder, 'test.db'), TRACINGLIGHT_SQLITE_DRIVER: 'sqljs',
  });
  await initDb();
  getSqlite().run(`INSERT INTO user(id,username,real_name,role) VALUES(1,'teacher','T','teacher'),(3,'student','S','student'),(4,'other','O','student');
    INSERT INTO course(id,name,teacher_id) VALUES(1,'Course',1);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'Point');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(11,1,1,'single_choice','medium','Synthetic','A',20);`);
});
after(() => { closeDb(); rmSync(folder, { recursive: true, force: true }); });

function paper(id: number, limit: number | null = 3) {
  getSqlite().run(`INSERT INTO exam(id,course_id,teacher_id,title,status,start_at,question_ids,proctor_config)
      VALUES(${id},1,1,'Demo','active','2020-01-01','[11]','{"max_fullscreen_exits":${limit},"max_switch":3}');
    INSERT INTO exam_enroll(id,exam_id,student_id) VALUES(${id},${id},3);
    INSERT INTO exam_attempt(id,exam_id,enroll_id,student_id,started_at,deadline)
      VALUES(${id},${id},${id},3,'2020-01-01','2099-01-01');`);
  const params = Promise.resolve({ id: String(id) });
  const request = (body: object, userId = 3) => new NextRequest('http://localhost/', {
    method: 'POST', headers: { Authorization: userId ? 'Bearer ' + jwt.sign({ userId }, secret) : '' },
    body: JSON.stringify({ attempt_id: id, ...body }),
  });
  return {
    send: (body: object, userId?: number) => report(request(body, userId), { params }),
    save: (answer: string) => save(request({ answers: [{ question_id: 11, student_answer: answer }] }), { params }),
    detect: (body: object, userId?:number) => recordDetection(request(body,userId), {params}),
    attempt: () => getDb().select().from(examAttempt).where(eq(examAttempt.id, id)).get()!,
    tasks: () => getDb().select().from(examGrading).where(eq(examGrading.exam_id, id)).all(),
    events: () => getDb().select().from(examProctorEvent).where(eq(examProctorEvent.attempt_id, id)).all(),
  };
}

const exit = (count: number) => ({
  fullscreen_exit_count: count, events: [{ type: 'fullscreen_exit', detail: { count } }],
});

test('camera check is bound to the live enrolled attempt and never marks a skip or empty report as detected', async () => {
  const p = paper(7);
  const sql = getSqlite();
  const detected = { single_person_detected: true };
  assert.equal((await p.detect(detected)).status, 403);
  sql.run(`UPDATE exam SET proctor_config='{"require_face":true}' WHERE id=7`);
  assert.equal((await p.detect(detected, 4)).status, 403);
  assert.equal((await p.detect({})).status, 400);
  assert.equal((await p.detect({ ...detected, attempt_id: 1 })).status, 409);
  sql.run("UPDATE exam_attempt SET face_strategy='skipped' WHERE id=7");
  assert.equal((await p.detect(detected)).status, 409);
  sql.run("UPDATE exam_attempt SET face_strategy='once' WHERE id=7; UPDATE exam_enroll SET allow=0 WHERE id=7");
  assert.equal((await p.detect(detected)).status, 403);
  sql.run("UPDATE exam_enroll SET allow=1 WHERE id=7; UPDATE exam_attempt SET deadline='2021-01-01' WHERE id=7");
  assert.equal((await p.detect(detected)).status, 409);
  assert.equal(p.attempt().face_verified, false);
  sql.run("UPDATE exam_attempt SET deadline='2099-01-01' WHERE id=7");
  assert.equal((await p.detect(detected)).status, 200);
  assert.equal(p.attempt().face_verified, true);
  const at = p.attempt().face_verified_at;
  assert.ok(at);
  assert.equal((await p.detect(detected)).status, 200);
  assert.equal(p.attempt().face_verified_at, at);
});
const final = { ...exit(4), revision: 0, answers: [{ question_id: 11, student_answer: 'B', marked: true }] };

test('device preflight distinguishes camera API, detector, sharing and fullscreen without opening devices', t => {
  const globals = {
    navigator: { mediaDevices: {
      getUserMedia: () => assert.fail('preflight must not request camera access'),
      getDisplayMedia: () => assert.fail('preflight must not request a tab'),
      setCaptureHandleConfig: () => assert.fail('preflight must not register a capture handle'),
    } },
    document: { fullscreenEnabled: false, documentElement: { requestFullscreen: () => assert.fail('preflight must not request fullscreen') } },
    window: { isSecureContext: true, crypto: {randomUUID} },
  };
  for (const [name,value] of Object.entries(globals)) {
    const previous=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{
      if(previous) Object.defineProperty(globalThis,name,previous);
      else Reflect.deleteProperty(globalThis,name);
    });
  }
  assert.deepEqual(examDeviceSupport(),{secure:true,camera:true,detector:false,share:true,fullscreen:false});
  globals.document.fullscreenEnabled=true;
  Object.assign(globals.window,{FaceDetector:class {constructor(){assert.fail('preflight must not start detection');}}});
  Reflect.deleteProperty(globals.navigator.mediaDevices,'setCaptureHandleConfig');
  assert.deepEqual(examDeviceSupport(),{secure:true,camera:true,detector:true,share:false,fullscreen:true});
  globals.window.isSecureContext=false;
  assert.equal(examDeviceSupport().camera,false);
  assert.equal(examDeviceSupport().share,false);
});

test('fourth exit submits the latest unsaved snapshot exactly once, even if draft saving failed', async () => {
  const p = paper(1);
  for (const count of [1, 2, 2, 3]) {
    assert.equal((await (await p.send(exit(count))).json()).fullscreen_exit_count, count);
    assert.equal(p.attempt().status, 'in_progress');
  }
  const receipt = await (await p.send(final)).json();
  assert.equal(receipt.auto_submitted, true);
  assert.equal(receipt.reason, 'fullscreen_overflow');
  assert.equal((await (await p.send(final)).json()).finished, true);
  assert.equal(p.events().length, 4);
  assert.equal(p.tasks().length, 1);
  assert.equal(p.tasks()[0].student_answer, 'B');
  assert.equal(p.tasks()[0].status, 'queued');
  assert.equal((await p.save('A')).status, 403);
});

test('a different account, stale attempt or revoked enrollment cannot trigger submission', async () => {
  const p = paper(2);
  assert.equal((await p.send(final, 0)).status, 401);
  assert.equal((await p.send(final, 4)).status, 403);
  assert.equal((await p.send({ ...final, attempt_id: 1 })).status, 409);
  getSqlite().run('UPDATE exam_enroll SET allow=0 WHERE id=2');
  assert.equal((await p.send(final)).status, 403);
  assert.equal(p.events().length, 0);
  assert.equal(p.attempt().status, 'in_progress');
  assert.equal(p.tasks().length, 0);
});

test('stale and late snapshots cannot overwrite a newer server draft on forced submission', async () => {
  for (const id of [3, 4]) {
    const p = paper(id);
    const saved = await (await p.save('A')).json();
    if (id === 4) getSqlite().run("UPDATE exam_attempt SET deadline='2021-01-01' WHERE id=4");
    const receipt = await (await p.send({ ...final, revision: id === 3 ? 0 : Date.parse(saved.saved_at) })).json();
    assert.equal(receipt.auto_submitted, true);
    assert.equal(receipt.used_saved_answers, true);
    assert.equal(p.tasks()[0].student_answer, 'A');
  }
});

test('lock-only policy permits fullscreen recovery but switch limits still apply', async () => {
  const p = paper(5, null);
  await p.send(final);
  assert.equal(p.attempt().status, 'in_progress');
  assert.equal(p.tasks().length, 0);
  const receipt = await (await p.send({ ...final, switch_count: 4, events: [{ type: 'switch_away' }] })).json();
  assert.equal(receipt.reason, 'switch_overflow');
  assert.equal(p.tasks()[0].student_answer, 'B');
});

test('a final answer snapshot needs its version and only the current paper’s questions', async () => {
  const p = paper(6);
  for (const payload of [
    { ...final, revision: undefined }, { ...final, attempt_id: undefined },
    { ...final, answers: [...final.answers, ...final.answers] },
    { ...final, answers: [{ question_id: 999, student_answer: 'B' }] },
  ]) {
    assert.equal((await p.send(payload)).status, 400);
  }
  assert.equal(p.events().length, 0);
  assert.equal(p.attempt().status, 'in_progress');
  assert.equal(p.tasks().length, 0);
});
