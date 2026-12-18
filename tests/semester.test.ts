import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { closeDb, getDb, initDb } from '../src/storage/database/db';
import { academicSemester, auditLog, course, user } from '../src/storage/database/shared/schema';
import { POST } from '../src/app/api/admin/semesters/route';
import { GET } from '../src/app/api/admin/overview/route';
import { listSemesters } from '../src/services/semesters';

const dir=mkdtempSync(join(tmpdir(),'tl-semester-'));
const secret='semester-tests-local-only';
before(async()=>{
  Object.assign(process.env,{DATABASE_PATH:join(dir,'private.db'),JWT_SECRET:secret});
  await initDb();
  getDb().insert(user).values(['admin','teacher','student','assistant'].map((role,i)=>({
    id:i+1,username:'test-'+role,real_name:role,role,
  }))).run();
  getDb().insert(course).values({name:'旧课程',semester:'历史春季班',teacher_id:2}).run();
});
beforeEach(()=>{
  getDb().delete(academicSemester).run();
  getDb().delete(auditLog).run();
});
after(()=>{closeDb();rmSync(dir,{recursive:true,force:true});});

const headers=(userId:number)=>userId?{Authorization:'Bearer '+jwt.sign({userId,role:'admin'},secret)}:new Headers();
const read=(id=1)=>GET(new NextRequest('http://localhost/api/admin/overview?view=courses',{headers:headers(id)}));
const save=(body:object,id=1)=>POST(new NextRequest('http://localhost/api/admin/semesters',{
  method:'POST',headers:headers(id),body:JSON.stringify(body),
}));
const first={action:'create',year:2027,term:1,start:'2027-09-01',end:'2028-01-31',current:true,previous:null};
const second={...first,term:2,start:'2028-02-29',end:'2028-07-10'};

test('server checks actual admin role even with an admin claim',async()=>{
  for(const id of [0,2,3,4]) {
    assert.equal((await save(first,id)).status,id?403:401);
    assert.notEqual((await read(id)).status,200);
  }
  assert.equal(listSemesters().length,0);
});

test('rejects malformed terms, fake leap days, reversed ranges, duplicates and spoofed operators',async()=>{
  for(const patch of [{year:2027.5},{term:0},{term:5},{start:'2027-02-29'},{end:'2029-04-01'},
    {end:'2027-08-31'},{end:'2028-01-2'},{operator_id:2},{current:'true'}])
    assert.equal((await save({...first,...patch})).status,400);
  const {id}=await (await save(first)).json();
  assert.equal((await save({...first,previous:id})).status,409);
  assert.equal(listSemesters().length,1);
  assert.equal(getDb().select().from(auditLog).all().length,1);
});

test('atomic switch, optimistic edits, persisted after restart, historical text preserved',async()=>{
  const {id}=await (await save(first)).json();
  assert.equal((await save(second)).status,409);
  const {id:other}=await (await save({...second,previous:id})).json();
  assert.equal(listSemesters().find(s=>s.current)?.id,other);
  const swap={action:'switch',id,previous:other,version:2};
  assert.equal((await save(swap)).status,200);
  assert.equal((await save(swap)).status,409);
  assert.throws(()=>getDb().insert(academicSemester).values({
    year:2028,term:1,start:'2028-09-01',end:'2029-01-01',current:true,
  }).run());
  const edit={...first,action:'edit',id,previous:id,end:'2028-01-16',version:3};
  assert.equal((await save(edit)).status,200);
  assert.equal((await save(edit)).status,409);
  closeDb();
  await initDb();
  const result=await (await read()).json();
  assert.equal(result.data.courses[0].semester,'历史春季班');
  assert.equal(result.semesters[0].code,'2027-2028-1');
  assert.equal(result.semesters[0].end,edit.end);
  assert.equal(result.semesters[0].current,true);
  assert.equal(result.semesters[1].current,false);
  const logs=getDb().select().from(auditLog).orderBy(auditLog.id).all();
  assert.deepEqual(logs.map(l=>l.action),['semester_create','semester_create','semester_switch','semester_edit']);
  assert.ok(logs.every(l=>l.operator_id===1 && l.operator_name==='test-admin' && l.target_type==='semester'));
  assert.match(logs[2].detail??'',/2027-2028-2 → 2027-2028-1/);
  assert.equal((await save({...edit,current:false,version:4})).status,200);
  assert.equal(listSemesters().filter(row=>row.current).length,0);
});

test('failed audit rolls back the entire current-semester change',async()=>{
  const {id}=await (await save(first)).json();
  getDb().run(sql.raw("CREATE TRIGGER fail_log BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT,'test only'); END"));
  try {
    assert.equal((await save({...second,previous:id})).status,500);
    assert.deepEqual(listSemesters().map(s=>[s.id,s.current,s.version]),[[id,true,1]]);
  } finally {
    getDb().run(sql.raw('DROP TRIGGER fail_log'));
  }
});
