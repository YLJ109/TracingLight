import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { closeDb, getDb, initDb } from '../src/storage/database/db';
import { course, knowledgePoint, modelUsageContext, modelUsage, systemConfig, user } from '../src/storage/database/shared/schema';
import { createAIClient } from '../src/lib/ai/client';
import { logUsage, usageStatement, usageSummary } from '../src/services/model-usage';
import { POST } from '../src/app/api/admin/config/route';

const dir = mkdtempSync(join(tmpdir(),'tl-ai-budget-'));
const messages = [{role:'user' as const,content:'synthetic'}];
const secret = 'synthetic-test-only-private-budget';
before(async()=>{
  Object.assign(process.env,{DATABASE_PATH:join(dir,'test.db'),JWT_SECRET:secret,AI_PROVIDER:'deepseek',DEEPSEEK_API_KEY:'synthetic'});
  await initDb();
  getDb().insert(user).values({id:1,username:'operator',real_name:'Demo',role:'admin'}).run();
});
beforeEach(()=>{
  process.env.AI_EXECUTION_MODE='direct';
  getDb().delete(modelUsage).run();
  getDb().delete(systemConfig).run();
});
after(()=>{closeDb();rmSync(dir,{recursive:true,force:true});});

const save=(key:string,value:string,authorized=true)=>POST(new NextRequest('http://localhost/api/admin/config',{
  method:'POST',headers:authorized?{Authorization:'Bearer '+jwt.sign({userId:1,role:'admin'},secret)}:{},body:JSON.stringify({key,value}),
}));

test('daily limit validates positive amounts, counts and administrator access',async()=>{
  assert.equal((await save('ai_daily_calls','3',false)).status,401);
  for (const invalid of ['-1','2.5','1e3',' 3','100000000']) assert.equal((await save('ai_daily_calls',invalid)).status,400);
  for (const invalid of ['-1','NaN','1e3','0.001','2.0000000']) assert.equal((await save('ai_daily_cost',invalid)).status,400);
  assert.equal((await save('ai_daily_calls','3')).status,200);
  assert.equal((await save('ai_daily_cost','1.50')).status,200);
  assert.equal((await save('ai_daily_cost','')).status,200);
});

test('priced spend reaches warning, then blocks direct, stream and queue, and clears with the setting',async t=>{
  getDb().insert(systemConfig).values(Object.entries({rate_model:'deepseek-flash',rate_input:'10',rate_output:'20',ai_daily_cost:'1'}).map(([key,value])=>({key,value}))).run();
  getDb().insert(modelUsage).values({model:'other',day:'1999-01-01',cost:100,bytes:2}).run();
  logUsage('deepseek-flash',{prompt_tokens:80000,completion_tokens:0});
  assert.equal(usageSummary().today.state,'warning');
  logUsage('deepseek-flash',{prompt_tokens:0,completion_tokens:10000});
  assert.equal(usageSummary().today.state,'blocked');
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({choices:[{message:{content:'ok'}}]});});
  const client=await createAIClient();
  await assert.rejects(client.invoke(messages),{status:429});
  await assert.rejects(client.stream(messages).next(),{status:429});
  process.env.AI_EXECUTION_MODE='worker';
  await assert.rejects((await createAIClient()).invoke(messages),{status:429});
  assert.equal(calls,0);
  process.env.AI_EXECUTION_MODE='direct';
  assert.equal((await save('ai_daily_cost','0')).status,200);
  await client.invoke(messages);
  assert.equal(calls,1);
});

test('same-client in-flight calls deduplicate, failures release capacity, unpriced calls count',async t=>{
  getDb().insert(systemConfig).values({key:'ai_daily_calls',value:'1'}).run();
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    if(calls===1) throw new Error('simulated outage');
    return Response.json({choices:[{message:{content:'ok'}}]});
  });
  const client=await createAIClient();
  await assert.rejects(client.invoke(messages),{status:503});
  const a=client.invoke(messages);
  const b=client.invoke(messages);
  await assert.rejects(client.invoke([{role:'user',content:'different'}]),{status:429});
  await Promise.all([a,b]);
  assert.equal(calls,2);
  assert.equal(usageSummary().today.unpriced,1);
  await assert.rejects(client.invoke(messages),{status:429});
});

test('Beijing midnight resets active limits and retains a history of unpriced calls',async t=>{
  let now = Date.parse('2026-12-17T15:59:59Z');
  t.mock.method(Date,'now',()=>now);
  getDb().insert(systemConfig).values([{key:'ai_daily_calls',value:'1'},{key:'ai_daily_cost',value:'10'}]).run();
  logUsage('deepseek-flash',{prompt_tokens:123,completion_tokens:456});
  const before=usageSummary();
  assert.equal(before.pricingReady,false);
  assert.equal(before.today.day,'2026-12-17');
  assert.equal(before.today.state,'blocked');
  assert.equal(before.today.unpriced,1);
  assert.equal(before.models[0].cost,null);
  assert.equal(before.models[0].input,123);
  assert.equal(before.models[0].output,456);
  now += 1000;
  const after=usageSummary();
  assert.equal(after.today.day,'2026-12-18');
  assert.equal(after.today.state,'normal');
  assert.equal(after.today.calls,0);
  assert.equal(after.models.length,0);
  assert.equal(after.rows[0].cost,null);
  assert.equal(after.rows[0].calls,1);
});

test('a streamed reply records usage once and malformed usage is never priced',async t=>{
  getDb().insert(systemConfig).values(Object.entries({rate_model:'deepseek-flash',rate_input:'10',rate_output:'20',ai_daily_cost:'1'}).map(([key,value])=>({key,value}))).run();
  t.mock.method(globalThis,'fetch',async()=>new Response([
    'data: '+JSON.stringify({choices:[{delta:{content:'ok'}}]}),
    'data: '+JSON.stringify({choices:[],usage:{prompt_tokens:1000,completion_tokens:500}}),
    'data: [DONE]', '',
  ].join('\n')));
  const ai=await createAIClient();
  let content='';
  for await (const chunk of ai.stream(messages)) content+=chunk.content;
  assert.equal(content,'ok');
  logUsage('deepseek-flash',{prompt_tokens:-1,completion_tokens:10});
  const stats=usageSummary();
  assert.equal(stats.pricingReady,true);
  assert.equal(stats.today.calls,2);
  assert.equal(stats.today.unpriced,1);
  assert.equal(stats.today.spent,0.02);
  assert.equal(stats.models[0].input,1000);
});

test('verified AI requests persist attribution without user content, unknown history stays unassigned',async t=>{
  const {POST:generate}=await import('../src/app/api/ai/generate-questions/route');
  const {GET:overview}=await import('../src/app/api/admin/overview/route');
  const db=getDb();
  db.insert(user).values({id:2,role:'teacher',real_name:'Private Name',username:'demo_teacher'}).run();
  db.insert(course).values({id:48,name:'Private Course',teacher_id:2}).run();
  db.insert(knowledgePoint).values({id:48,course_id:48,name:'Private topic'}).run();
  const auth=(userId:number,role:string)=>({Authorization:'Bearer '+jwt.sign({userId,role},secret)});
  const query='http://localhost/api/admin/overview?view=usage';
  assert.equal((await overview(new NextRequest(query,{headers:auth(2,'teacher')}))).status,401);
  const usage={prompt_tokens:21,completion_tokens:13};
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'malformed synthetic response'}}],usage}));
  const response=await generate(new NextRequest('http://localhost/',{
    method:'POST',headers:auth(2,'teacher'),
    body:JSON.stringify({course_id:48,knowledge_point_id:48,question_type:'single_choice',difficulty:'medium',count:1,persist:false,custom_prompt:'Private request',userId:1}),
  }));
  // Failed validation still incurred a metered response on every retry.
  assert.equal(response.status,502);
  const details=db.select().from(modelUsageContext).all();
  assert.equal(details.length,3);
  assert.ok(details.every(row=>row.actorId===2 && row.actorRole==='teacher' && row.feature==='generation' && row.courseId===48));
  logUsage('legacy');
  const read=await overview(new NextRequest(query,{headers:auth(1,'admin')}));
  assert.equal(read.status,200);
  const data=await read.json();
  assert.equal(read.headers.get('cache-control'),'private, no-store');
  assert.doesNotMatch(JSON.stringify(data),/Private Name|Private topic|Private request|malformed synthetic/);
  for (const [dimension,label] of Object.entries({account:'demo_teacher · 教师',course:'Private Course · #48',feature:'智能出题'})) {
    const [assigned,unknown]=data.recent[dimension];
    assert.equal(assigned.label,label);
    assert.equal(assigned.calls,3);
    assert.equal(assigned.input,63);
    assert.equal(unknown.label,'未归属');
    assert.equal(unknown.calls,1);
  }
});

test('invalid context cannot leave a partial usage row',()=>{
  logUsage('test',undefined,{feature:'image',courseId:999999});
  assert.equal(getDb().select().from(modelUsage).all().length,0);
  assert.equal(getDb().select().from(modelUsageContext).all().length,0);
});

test('exam submission attributes generated feedback to the signed-in submitter and actual course',async t=>{
  const { POST:submit }=await import('../src/app/api/student/exams/[id]/submit/route');
  const db=getDb();
  for (const statement of [
    "INSERT INTO user(id,username,real_name,role) VALUES(81,'exam_t','Demo','teacher'),(82,'exam_s','Demo','student')",
    "INSERT INTO course(id,name,teacher_id) VALUES(81,'Exam course',81)",
    "INSERT INTO knowledge_point(id,course_id,name) VALUES(81,81,'Queues')",
    "INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,options,answer,default_score) VALUES(81,81,81,'short_answer','medium','Synthetic','[]','A',10)",
    "INSERT INTO exam(id,course_id,teacher_id,title,start_at,question_ids) VALUES(81,81,81,'Demo','2020-01-01','[81]')",
    "UPDATE exam SET status='active' WHERE id=81",
    "INSERT INTO exam_enroll(id,exam_id,student_id) VALUES(81,81,82)",
    "INSERT INTO exam_attempt(id,exam_id,enroll_id,student_id,started_at,deadline) VALUES(81,81,81,82,'2020-01-01','2099-01-01')",
    "INSERT INTO exam_answer(attempt_id,exam_id,student_id,question_id,student_answer) VALUES(81,81,82,81,'B')",
  ]) db.run(sql.raw(statement));
  const { processExamGradingJobs }=await import('../src/modules/jobs/exam-grading');
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:JSON.stringify({
    total_score:7,full_score:10,dimension_scores:{knowledge_accuracy:70,logic_completeness:70,expression_clarity:70,expansion:0},
    annotations:[],unmastered_knowledge_ids:[],error_type:'',overall_comment:'Synthetic',
  })}}]}));
  const result=await submit(new NextRequest('http://localhost/',{
    method:'POST',headers:{Authorization:'Bearer '+jwt.sign({userId:82,role:'student'},secret)},
    body:JSON.stringify({actor:81,course_id:999,answers:[{question_id:81,student_answer:'B'}]}),
  }),{params:Promise.resolve({id:'81'})});
  assert.equal(result.status,200);
  assert.equal(db.select().from(modelUsageContext).all().length,0);
  await processExamGradingJobs();
  const rows=db.select().from(modelUsageContext).all();
  assert.equal(rows.length,1);
  assert.equal(rows[0].actorId,82);
  assert.equal(rows[0].actorRole,'student');
  assert.equal(rows[0].courseId,81);
  assert.equal(rows[0].feature,'exam');
});

test('metering only discounts verified cache hits and preserves historical charges',async()=>{
  const config={rate_model:'deepseek-flash',rate_input:'2',rate_output:'8',rate_cached_input:'0.04'};
  getDb().insert(systemConfig).values(Object.entries(config).map(([key,value])=>({key,value}))).run();
  const receipt={prompt_tokens:25339,completion_tokens:6097,prompt_cache_hit_tokens:19328,prompt_cache_miss_tokens:6011};
  logUsage('deepseek-flash',receipt);
  const row=getDb().select().from(modelUsage).get()!;
  assert.equal(row.cost,0.06157112);
  assert.equal(row.cacheHit,19328);
  assert.equal((await save('rate_cached_input','-1')).status,400);
  assert.equal((await save('rate_cached_input','0',false)).status,401);
  assert.equal((await save('rate_cached_input','0')).status,200);
  logUsage('deepseek-flash',receipt);
  const today=usageSummary().today;
  assert.equal(today.spent,0.06157112+0.060798);
});

test('absent cache data stays unknown and contradictory token counts never earn discounts',async()=>{
  getDb().insert(systemConfig).values(Object.entries({rate_model:'deepseek-flash',rate_input:'2',rate_output:'8',rate_cached_input:'0.04'}).map(([key,value])=>({key,value}))).run();
  for(const receipt of [{},{prompt_cache_hit_tokens:90,prompt_cache_miss_tokens:25},
    {prompt_cache_hit_tokens:-1,prompt_cache_miss_tokens:101},{prompt_cache_hit_tokens:100,prompt_cache_miss_tokens:0}]){
    logUsage('deepseek-flash',{prompt_tokens:100,completion_tokens:0,...receipt});
  }
  const rows=getDb().select().from(modelUsage).all();
  assert.deepEqual(rows.map(r=>r.cacheHit),[null,null,null,100]);
  assert.deepEqual(rows.map(r=>r.cost),[0.0002,0.0002,0.0002,0.000004]);
});

test('usage export is administrator-only, groups by Beijing day and omits private context',async()=>{
  const { GET }=await import('../src/app/api/admin/overview/route');
  getDb().insert(user).values({id:107,username:'other_student',real_name:'Test',role:'student'}).run();
  const request=(role?:string)=>GET(new NextRequest('http://localhost/api/admin/overview?view=usage-statement',{
    headers:role?{Authorization:'Bearer '+jwt.sign({userId:role==='admin'?1:107,role},secret)}:{},
  }));
  assert.equal((await request()).status,401);
  assert.equal((await request('student')).status,401);
  const now=Date.now();
  const day=(ago:number)=>new Date(now+8*3600000-ago*86400000).toISOString().slice(0,10);
  const row={day:day(29),model:'=unsafe',input:60,output:4,bytes:12};
  getDb().insert(modelUsage).values([
    {...row,cacheHit:50,cost:0.25},row,{...row,day:day(30)},{...row,day:day(-1)},
  ]).run();
  assert.deepEqual(usageStatement(now),[{day:row.day,model:row.model,calls:2,metered:2,input:120,
    output:8,cacheHit:50,cacheMiss:10,unknownInput:60,priced:1,cost:0.25}]);
  const result=await request('admin');
  assert.equal(result.status,200);
  assert.equal(result.headers.get('Cache-Control'),'private, no-store');
  const csv=await result.text();
  assert.equal(csv.split('\r\n').length,2);
  assert.ok(csv.includes('"\'=unsafe","2","2","120","50","10","60","8","1","1","0.2500000000"'));
  assert.doesNotMatch(csv,/operator|actor_id|course_id/);
});

test('legacy usage survives migration and a second startup with cache status unknown',async()=>{
  const db=getDb();
  db.insert(modelUsage).values({day:'2026-01-01',model:'legacy',input:15,output:3,cost:0.05,bytes:8}).run();
  db.run(sql.raw('ALTER TABLE model_usage DROP COLUMN cache_hit'));
  for(let i=0;i<2;i++){
    closeDb();
    await initDb();
    const rows=getDb().select().from(modelUsage).all();
    assert.equal(rows.length,1);
    assert.equal(rows[0].cacheHit,null);
    assert.equal(rows[0].cost,0.05);
  }
});
