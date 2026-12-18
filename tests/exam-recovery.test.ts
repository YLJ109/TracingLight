import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { clearDraft, decodeDraft, draftKey, encodeDraft, purgeExpiredDrafts, restoreDraft, storeDraft, warningMinutes } from '../src/features/exams/local-draft';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import jwt from 'jsonwebtoken';
import { closeDb, getSqlite, initDb } from '../src/storage/database/db';
import { GET as take } from '../src/app/api/student/exams/[id]/take/route';
import type { TakeData } from '../src/features/exams/take-types';

const paper:TakeData = {
  exam:{id:1,title:'',course_name:'',deadline:'',has_subjective:false,duration:60,grades_published:false},
  student:{id:3,username:'synthetic',real_name:''},
  attempt:{id:19,deadline:'2099-01-01',face_verified:false,face_strategy:'once'},
  draft_key:randomBytes(32).toString('base64'),
  paper_version:'original',revision:123,proctor_config:{},answers:[],questions:[],
  paper:[{id:12,question_type:'single_choice',order:1}],
};
const rows=[{question_id:12,student_answer:'',marked:true}];

test('same-tab drafts reject another attempt, stale revisions and changed questions',()=>{
  assert.notEqual(draftKey(3,1),draftKey(4,1));
  assert.notEqual(draftKey(3,1),draftKey(3,2));
  const raw=encodeDraft(paper,123,rows);
  assert.deepEqual(decodeDraft(raw,paper),rows);
  assert.equal(decodeDraft(raw,{...paper,revision:124}),null);
  assert.equal(decodeDraft(raw,{...paper,attempt:{...paper.attempt,id:20}}),null);
  assert.equal(decodeDraft(raw,{...paper,paper_version:'changed'}),null);
  assert.equal(decodeDraft(raw,{...paper,paper:[]}),null);
  assert.equal(decodeDraft('invalid',paper),null);
  assert.equal(decodeDraft(encodeDraft(paper,123,[{...rows[0],question_id:14}]),paper),null);
});

test('failed local write discards earlier revision and cannot claim local recovery',async()=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  let removed='';
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
    setItem(){ throw new Error('full'); },
    removeItem(key:string){removed=key;},
  }});
  try {
    assert.equal(await storeDraft(paper,123,rows),false);
    assert.equal(removed,draftKey(3,1));
  } finally {
    if(previous)Object.defineProperty(globalThis,'sessionStorage',previous);
    else Reflect.deleteProperty(globalThis,'sessionStorage');
  }
});

function storage(t:TestContext) {
  const make = (name:string) => {
    const previous=Object.getOwnPropertyDescriptor(globalThis,name);
    const value:Record<string,string>=Object.create(null);
    Object.defineProperties(value,{
      setItem:{value:(key:string,raw:string)=>{value[key]=raw;}},
      getItem:{value:(key:string)=>value[key]??null},
      removeItem:{value:(key:string)=>{delete value[key];}},
    });
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{
      if(previous)Object.defineProperty(globalThis,name,previous);
      else Reflect.deleteProperty(globalThis,name);
    });
    return value;
  };
  return {tab:make('sessionStorage'),device:make('localStorage')};
}
const key=draftKey(paper.student.id,paper.exam.id);
const edited=[{...rows[0],student_answer:'synthetic-sensitive-value'}];

test('browser restart recovers encrypted answers only after the correct key and attempt are supplied',async t=>{
  const {tab,device}=storage(t);
  assert.equal(await storeDraft(paper,123,edited),'device');
  for(const area of [tab,device]){
    assert.equal(Object.keys(area).length,1);
    assert.ok(!JSON.stringify(area).includes(edited[0].student_answer));
    assert.ok(!JSON.stringify(area).includes(paper.draft_key!));
  }
  delete tab[key];
  assert.equal((await restoreDraft({...paper,student:{...paper.student,id:4}})).draft,null);
  const restored=await restoreDraft(paper);
  assert.equal(restored.source,'device');
  assert.deepEqual(restored.draft,edited);
  assert.equal((await restoreDraft({...paper,draft_key:randomBytes(32).toString('base64')})).draft,null);
  assert.deepEqual(Object.keys(device),[]);
});

test('late encryption, older acknowledgements and submission cleanup cannot revive obsolete edits',async t=>{
  const {tab,device}=storage(t);
  const old=storeDraft(paper,123,rows);
  const latest=storeDraft(paper,123,edited);
  assert.equal(await old,false);
  assert.equal(await latest,'device');
  assert.deepEqual((await restoreDraft(paper)).draft,edited);
  await storeDraft(paper,125,edited);
  clearDraft(key,19,124);
  assert.equal(Object.keys(device).length,1);
  assert.deepEqual((await restoreDraft({...paper,revision:125})).draft,edited);
  const late=storeDraft(paper,125,rows);
  clearDraft(key,19);
  assert.equal(await late,false);
  assert.deepEqual(Object.keys(tab),[]);
  assert.deepEqual(Object.keys(device),[]);
});

test('expired, tampered, or stale drafts are discarded; the current tab takes priority',async t=>{
  const {tab,device}=storage(t);
  await storeDraft(paper,123,rows);
  const sameTab=tab[key];
  await storeDraft(paper,123,edited);
  tab[key]=sameTab;
  assert.deepEqual((await restoreDraft(paper)).draft,rows);
  delete tab[key];
  const name=Object.keys(device)[0];
  device[name]=JSON.stringify({...JSON.parse(device[name]),updated:1});
  assert.equal((await restoreDraft(paper)).draft,null);
  assert.deepEqual(Object.keys(device),[]);
  await storeDraft(paper,123,rows);
  assert.equal((await restoreDraft({...paper,revision:124})).stale,true);
  assert.deepEqual(Object.keys(device),[]);
  const now=Date.now();
  await storeDraft(paper,123,rows,now+30000);
  t.mock.method(Date,'now',()=>now+30001);
  purgeExpiredDrafts();
  assert.equal((await restoreDraft(paper)).draft,null);
  assert.deepEqual(Object.keys(device),[]);
  assert.deepEqual(Object.keys(tab),[]);
});

test('the authorized take response binds a no-store key to a single exam attempt',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'tl-exam-draft-'));
  const secret=randomBytes(32).toString('hex');
  const original={...process.env};
  Object.assign(process.env,{DATABASE_PATH:join(dir,'test.db'),TRACINGLIGHT_SQLITE_DRIVER:'sqljs',JWT_SECRET:secret});
  t.after(()=>{closeDb();process.env=original;rmSync(dir,{recursive:true,force:true});});
  await initDb();
  const db=getSqlite();
  db.run(`INSERT INTO user(id,username,real_name,role) VALUES(1,'t','T','teacher'),(3,'s','S','student'),(4,'o','O','student');
    INSERT INTO course(id,name,teacher_id) VALUES(1,'Course',1);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'Topic');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(12,1,1,'single_choice','medium','Synthetic','A',10);
    INSERT INTO exam(id,course_id,teacher_id,title,status,start_at,question_ids,proctor_config)
      VALUES(1,1,1,'Demo','active','2020-01-01','[12]','{"require_face":false}');
    INSERT INTO exam_enroll(id,exam_id,student_id) VALUES(1,1,3);
    INSERT INTO exam_attempt(id,exam_id,enroll_id,student_id,started_at,deadline)
      VALUES(19,1,1,3,'2020-01-01','2099-01-01');`);
  const get=async (userId=3)=>take(new NextRequest('http://localhost/',{headers:{
    authorization:userId?'Bearer '+jwt.sign({userId},secret):'',
  }}),{params:Promise.resolve({id:'1'})});
  for(const id of [0,1,4])assert.ok(!(await (await get(id)).json()).draft_key);
  const first=await get();
  assert.match(first.headers.get('cache-control')??'',/no-store/);
  const data=await first.json();
  assert.ok(data.draft_key && Buffer.from(data.draft_key,'base64').length===32);
  assert.ok(!JSON.stringify(data).includes(secret));
  assert.ok((await (await get()).json()).draft_key===data.draft_key);
  db.run("UPDATE exam_attempt SET started_at='2020-01-02' WHERE id=19");
  const changed=await (await get()).json();
  assert.ok(changed.draft_key && changed.draft_key!==data.draft_key);
  db.run("UPDATE exam_attempt SET status='submitted' WHERE id=19");
  assert.ok(!(await (await get()).json()).draft_key);
});

test('exam reminders cross 15/5 minutes once, including suspended tabs and time extensions',()=>{
  assert.equal(warningMinutes(null,920),null);
  assert.equal(warningMinutes(901,900),15);
  assert.equal(warningMinutes(900,899),null);
  assert.equal(warningMinutes(303,300),5);
  assert.equal(warningMinutes(910,290),5);
  assert.equal(warningMinutes(null,250),5);
  assert.equal(warningMinutes(100,1200),null);
  assert.equal(warningMinutes(1200,899),15);
  assert.equal(warningMinutes(810,0),null);
});
