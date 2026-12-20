import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { sql } from 'drizzle-orm';
import { initDb, closeDb, getDb } from '../src/storage/database/db';
import { POST as upload } from '../src/app/api/student/assignments/upload/route';
import { POST as publish } from '../src/app/api/teacher/assignments/lab-report/route';
import { GET as outline } from '../src/app/api/assignment-attachments/preview-text/[file]/route';
import { GET as preview } from '../src/app/api/assignment-attachments/preview/[file]/route';
import { GET as download } from '../src/app/api/assignment-attachments/[file]/route';
import { POST as submit } from '../src/app/api/student/assignments/submit/route';
import { POST as batchGrade } from '../src/app/api/ai/grade/batch/route';
import { POST as suggest } from '../src/app/api/teacher/assignments/grade/suggest/route';
import { POST as override } from '../src/app/api/teacher/assignments/grade/override/route';
import { POST as release } from '../src/app/api/teacher/assignments/[id]/publish-grades/route';
import { GET as studentWork } from '../src/app/api/student/assignments/[id]/route';
import { GET as timetable, POST as change, DELETE as cancelSlot } from '../src/app/api/courses/[id]/timetable/route';
import { GET as allTimetables } from '../src/app/api/student/timetable/route';
import { occurs, periodSpan } from '../src/lib/timetable';
import { computeGrade } from '../src/services/grading.service';
import { gradingTask, question } from '../src/storage/database/shared/schema';
import { eq } from 'drizzle-orm';

const secret='lab-report-synthetic-test-only-secret';
const report='CONTROLLED REPORT: Test measured 94 correct results out of 100.';
const guide='CONTROLLED GUIDE: Explain the mistakes observed in the test.';
const classRoute={params:Promise.resolve({id:'1'})};

function actor(id:number,role:string,path='/',body?:object|FormData) {
  const authorization='Bearer '+jwt.sign({userId:id,role,token_version:0},secret);
  const json=body&&!(body instanceof FormData);
  return new NextRequest('http://localhost'+path,{
    method:body?'POST':'GET',headers:json?{authorization,'Content-Type':'application/json'}:{authorization},
    body:json?JSON.stringify(body):body as FormData|undefined,
  });
}

function pdf(text:string) {
  const stream='BT /F1 12 Tf 30 700 Td ('+text+') Tj ET';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
  ];
  let out='%PDF-1.4\n';
  const offsets=objects.map((value,i)=>{const at=out.length;out+=(i+1)+' 0 obj\n'+value+'\nendobj\n';return String(at).padStart(10,'0')+' 00000 n \n';});
  return out+'xref\n0 6\n0000000000 65535 f \n'+offsets.join('')+
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+out.length+'\n%%EOF\n';
}

before(async()=>{
  const root=mkdtempSync(join(tmpdir(),'tl-lab-'));
  process.env.DATABASE_PATH=join(root,'lab.db');
  process.env.ASSIGNMENT_ATTACHMENT_DIR=join(root,'attachments');
  process.env.JWT_SECRET=secret;
  process.env.AI_PROVIDER='legacy';
  process.env.ZHIPU_API_KEY='synthetic-lab-fixture';
  await initDb();
  const statements=[
    "insert into school(id,name) values (1,'School')",
    "insert into college(id,school_id,name) values (1,1,'College')",
    "insert into major(id,college_id,name) values (1,1,'Major')",
    "insert into class(id,major_id,name) values (1,1,'Class 1'),(2,1,'Class 2')",
    "insert into user(id,username,real_name,role,class_id) values (1,'teacher','Teacher','teacher',null),(2,'student','Student','student',1),(3,'outside','Outside','student',2)",
    "insert into course(id,name,teacher_id,class_id) values (1,'Computer Vision',1,1)",
    "insert into knowledge_point(id,name,course_id) values (1,'Evaluation metrics',1)",
  ];
  for (const statement of statements) getDb().run(sql.raw(statement));
});
after(()=>closeDb());

async function addFile(id:number,role:string,name:string,source:string) {
  const data=new FormData();
  data.append('files',new File([source],name));
  const reply=await upload(actor(id,role,'/',data));
  assert.equal(reply.status,200);
  const [file]= (await reply.json()).data;
  return file as {name:string; path:string};
}
const access=(file:{path:string})=>({params:Promise.resolve({file:file.path.split('/').at(-1)!})});

test('one experiment publishes with a private guide, accepts a private report, and grades extracted evidence',async t=>{
  const reference=await addFile(1,'teacher','guide.pdf',pdf(guide));
  const template=await addFile(1,'teacher','template.docx','PK\x03\x04 fixture');
  assert.equal((await outline(actor(2,'student'),access(reference))).status,404);
  const data={
    course_id:1,knowledge_point_id:1,title:'Image classification experiment',instructions:'Summarize the evaluation.',
    rubric:'Award up to 100 based on evidence and analysis.',score:100,
    opens:new Date(Date.now()-3600000).toISOString(),closes:new Date(Date.now()+3600000).toISOString(),
    guide:{name:reference.name,path:reference.path},
    reportTemplate:{name:template.name,path:template.path},
  };
  const created=await publish(actor(1,'teacher','/',data));
  assert.equal(created.status,201);
  const work=(await created.json()).data.id;
  assert.equal((await (await publish(actor(1,'teacher','/',data))).json()).data.id,work);
  const q=getDb().select().from(question).where(eq(question.course_id,1)).get()!;
  const readable=await outline(actor(2,'student'),access(reference));
  assert.equal(readable.status,200);
  assert.match(JSON.stringify(await readable.json()),/CONTROLLED GUIDE/);
  assert.equal((await outline(actor(3,'student'),access(reference))).status,404);
  const named=await download(actor(2,'student','/?name='+encodeURIComponent('实验报告模板.docx')),access(template));
  assert.equal(named.status,200);
  assert.ok(named.headers.get('content-disposition')?.includes(encodeURIComponent('实验报告模板.docx')));
  const page=await preview(actor(2,'student','/?page=1'),access(reference));
  assert.equal(page.status,200);
  assert.equal(page.headers.get('content-type'),'image/png');

  const studentFile=await addFile(2,'student','private-student-file.pdf',pdf(report+' Student personal data: student@example.test'));
  assert.equal((await outline(actor(1,'teacher'),access(studentFile))).status,404);
  const answer=JSON.stringify({files:[studentFile],template:{}});
  const missing=await submit(actor(2,'student','/',{assignment_id:work,answers:[{question_id:q.id,student_answer:JSON.stringify({files:[],template:{purpose:'已填'}})}]}));
  assert.equal(missing.status,400);
  const posted=await submit(actor(2,'student','/',{assignment_id:work,answers:[{question_id:q.id,student_answer:answer}]}));
  assert.equal(posted.status,200);
  assert.equal((await outline(actor(1,'teacher'),access(studentFile))).status,200);
  assert.equal((await outline(actor(3,'student'),access(studentFile))).status,404);

  let calls=0;
  t.mock.method(globalThis,'fetch',async (_url:unknown, options:RequestInit)=>{
    calls++;
    assert.match(String(options.body),/CONTROLLED REPORT/);
    assert.match(String(options.body),/CONTROLLED GUIDE/);
    assert.doesNotMatch(String(options.body),/private-student-file|student@example\.test/);
    assert.match(String(options.body),/unmastered_knowledge_ids 只能是 \[\] 或 \[1\]/);
    return Response.json({choices:[{message:{content:JSON.stringify({
      total_score:calls===1?94:88,full_score:100,dimension_scores:{knowledge_accuracy:94,logic_completeness:94,expression_clarity:94,expansion:0},
      annotations:[],unmastered_knowledge_ids:[],error_type:'none',overall_comment:'Synthetic report verified',
    })}}]});
  });
  const batch=await batchGrade(actor(1,'teacher','/',{assignment_id:work,student_id:2}));
  assert.equal(batch.status,200);
  const details={params:Promise.resolve({id:String(work)})};
  const read=async()=>(await (await studentWork(actor(2,'student'),details)).json()).data;
  assert.equal((await read()).my_score,null);
  assert.equal((await release(actor(1,'teacher'),details)).status,200);
  assert.equal((await read()).my_score,94);
  const original = getDb().select().from(gradingTask).where(eq(gradingTask.assignment_id,work)).get()!;
  const requested={grading_task_id:original.id};
  const unchanged=await override(actor(1,'teacher','/',{...requested,override_comment:''}));
  assert.equal((await unchanged.json()).pending_publication,false);
  assert.equal((await suggest(actor(2,'student','/',requested))).status,401);
  const proposed=await suggest(actor(1,'teacher','/',requested));
  assert.equal(proposed.status,200);
  const {data:suggestion}=await proposed.json();
  assert.equal(suggestion.score,88);
  assert.equal((await read()).my_score,94);
  assert.deepEqual(getDb().select().from(gradingTask).where(eq(gradingTask.id,original.id)).get(),original);
  const apply={...requested,override_score:suggestion.score,override_comment:'Teacher confirmed 88',expected_revision:suggestion.revision};
  assert.equal((await override(actor(1,'teacher','/',apply))).status,200);
  assert.equal((await read()).my_score,94);
  assert.equal((await read()).questions[0].grading.teacher_comment,null);
  assert.equal((await override(actor(1,'teacher','/',apply))).status,409);
  assert.equal((await release(actor(1,'teacher'),details)).status,200);
  const published=await read();
  assert.equal(published.my_score,88);
  assert.equal(published.questions[0].grading.teacher_comment,'Teacher confirmed 88');
  assert.deepEqual(published.questions[0].grading.annotations,[]);
  const unreadable=await addFile(2,'student','scan.pdf','no readable content');
  await assert.rejects(computeGrade(q,JSON.stringify({files:[unreadable]}),'Evaluation metrics',undefined,null,100,undefined,2),/查看原件/);
  assert.equal(calls,2);
});

test('timetable reuses course membership, updates a slot, and rejects overlaps',async()=>{
  const slot={day_of_week:2,start_time:'10:00',end_time:'11:30',location:'Lab 2'};
  assert.equal((await change(actor(2,'student','/',slot),classRoute)).status,403);
  const added=await change(actor(1,'teacher','/',slot),classRoute);
  assert.equal(added.status,200);
  const {data}=await added.json();
  assert.equal((await change(actor(1,'teacher','/',{...slot,start_time:'11:00'}),classRoute)).status,409);
  assert.equal((await change(actor(1,'teacher','/',{...slot,id:data.id,location:'Lab 4'}),classRoute)).status,200);
  const reply=await timetable(actor(2,'student'),classRoute);
  assert.equal((await reply.json()).rows[0].location,'Lab 4');
  assert.equal((await timetable(actor(3,'student'),classRoute)).status,404);
  assert.equal((await cancelSlot(actor(2,'student','/',{id:data.id}),classRoute)).status,403);
  assert.equal((await cancelSlot(actor(1,'teacher','/',{id:data.id}),classRoute)).status,200);
  assert.equal((await cancelSlot(actor(1,'teacher','/',{id:data.id}),classRoute)).status,404);
  assert.equal((await (await timetable(actor(2,'student'),classRoute)).json()).rows.length,0);
  assert.equal((await change(actor(1,'teacher','/',slot),classRoute)).status,200);
});

test('the student timetable combines courses while respecting dated and alternating slots',async()=>{
  getDb().run(sql.raw("insert into course(id,name,teacher_id,class_id) values (2,'Database Lab',1,1)"));
  const target={params:Promise.resolve({id:'2'})};
  const slot={day_of_week:2,start_time:'08:00',end_time:'09:40',location:'Lab 6',frequency:'odd',from:'2026-09-07',until:'2026-09-27'};
  assert.equal((await change(actor(1,'teacher','/',slot),target)).status,200);
  assert.equal((await change(actor(1,'teacher','/',{...slot,frequency:'even',location:'Lab 7'}),target)).status,200);
  assert.equal((await change(actor(1,'teacher','/',{...slot,frequency:'once',from:'2026-09-08'}),target)).status,409);
  const {rows}=await (await allTimetables(actor(2,'student'))).json();
  assert.deepEqual([...new Set(rows.map((row:{course_id:number})=>row.course_id))].sort(),[1,2]);
  const left=rows.find((row:{location:string})=>row.location==='Lab 6');
  const right=rows.find((row:{location:string})=>row.location==='Lab 7');
  assert.deepEqual(periodSpan(left),{first:0,last:1});
  assert.equal(occurs(left,Date.parse('2026-09-08')),true);
  assert.equal(occurs(left,Date.parse('2026-09-15')),false);
  assert.equal(occurs(right,Date.parse('2026-09-15')),true);
  assert.equal(occurs(right,Date.parse('2026-09-29')),false);
  assert.equal((await (await allTimetables(actor(3,'student'))).json()).rows.length,0);
});
