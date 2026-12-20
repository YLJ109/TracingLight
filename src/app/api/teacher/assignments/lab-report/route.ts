import { open } from 'node:fs/promises';
import { NextRequest, NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { assignmentAttachmentFile, assignmentAttachmentOwner, attachmentPathPrefix } from '@/lib/assignment-attachments';
import { courseStudentIds } from '@/lib/course-access';
import { requireAuth } from '@/lib/server-auth';
import { getDb, saveDb } from '@/storage/database/db';
import { assignment, course, knowledgePoint, notification, question } from '@/storage/database/shared/schema';

const document=z.object({name:z.string().trim().min(1).max(300),path:z.string().max(200)}).strict();
const input = z.object({
  course_id:z.number().int().positive(),
  knowledge_point_id:z.number().int().positive(),
  title:z.string().trim().min(1).max(150),
  instructions:z.string().trim().min(1).max(8000),
  rubric:z.string().trim().min(1).max(4000),
  opens:z.iso.datetime(), closes:z.iso.datetime(),
  score:z.number().int().min(1).max(100),
  guide:document,
  reportTemplate:document,
}).strict();

async function checkedDocument(file:z.infer<typeof document>, owner:number, extension:'pdf'|'docx') {
  const id=file.path.startsWith(attachmentPathPrefix)?file.path.slice(attachmentPathPrefix.length):'';
  const path=assignmentAttachmentFile(id);
  if (!path || assignmentAttachmentOwner(id)!==owner || !id.endsWith('.'+extension) ||
    !file.name.toLowerCase().endsWith('.'+extension)) return null;
  const handle=await open(path,'r').catch(()=>null);
  if (!handle) return null;
  try {
    const info=await handle.stat();
    if (!info.isFile() || info.size<5 || info.size>20*1024*1024) return null;
    const header=Buffer.alloc(5);
    await handle.read(header,0,header.length,0);
    if (extension==='pdf'?header.toString('ascii')!=='%PDF-':header.readUInt32LE()!==0x04034b50) return null;
    return {...file,size:info.size,kind:extension==='pdf'?'instructions':'report-template'};
  } finally { await handle.close(); }
}

export async function POST(request: NextRequest) {
  const teacher=await requireAuth(request,'teacher');
  if (!teacher) return NextResponse.json({error:'请使用教师账号登录'}, {status:401});
  const parsed=input.safeParse(await request.json().catch(()=>null));
  if (!parsed.success) return NextResponse.json({error:'请填写实验任务，并分别上传 PDF 指导书和 Word 报告模板'}, {status:400});
  const data=parsed.data;
  if (Date.parse(data.closes)<=Math.max(Date.now(),Date.parse(data.opens))) return NextResponse.json({error:'截止时间须晚于开放时间和当前时间'}, {status:400});
  const db=getDb();
  const scope=and(eq(course.id,data.course_id),eq(course.teacher_id,teacher.userId));
  if (!db.select({id:course.id}).from(course).where(scope).get()) return NextResponse.json({error:'无权在此课程发布'}, {status:403});
  if (!db.select({id:knowledgePoint.id}).from(knowledgePoint).where(and(eq(knowledgePoint.id,data.knowledge_point_id),eq(knowledgePoint.course_id,data.course_id))).get())
    return NextResponse.json({error:'请选择本课程的知识点'}, {status:400});

  const [guide,reportTemplate]=await Promise.all([
    checkedDocument(data.guide,teacher.userId,'pdf'),checkedDocument(data.reportTemplate,teacher.userId,'docx'),
  ]);
  if (!guide||!reportTemplate) return NextResponse.json({error:'请上传可读取的 PDF 指导书和 .docx 报告模板'}, {status:400});

  const row=db.transaction(tx=>{
    if (!tx.select({id:course.id}).from(course).where(scope).get()) return null;
    const existing=tx.select().from(assignment).where(and(eq(assignment.course_id,data.course_id),
      eq(assignment.teacher_id,teacher.userId),eq(assignment.title,data.title),eq(assignment.start_time,data.opens),
      eq(assignment.end_time,data.closes))).all();
    const prior=existing.find(work=>{
      const ids=work.question_ids as number[];
      if (ids.length!==1) return false;
      const item=tx.select().from(question).where(and(eq(question.id,ids[0]),eq(question.question_type,'attachment'))).get();
      const options=item?.options as {templateFiles?:{path:string}[]}|undefined;
      return item?.content===data.instructions&&item.answer===data.rubric&&item.default_score===data.score&&
        options?.templateFiles?.[0]?.path===guide.path&&options.templateFiles[1]?.path===reportTemplate.path;
    });
    if (prior) return prior;
    const report=tx.insert(question).values({
      course_id:data.course_id,knowledge_point_id:data.knowledge_point_id,question_type:'attachment',
      content:data.instructions,answer:data.rubric,difficulty:'medium',source:'manual',default_score:data.score,
      options:{templateFiles:[guide,reportTemplate],template:{}},
    }).returning({id:question.id}).get();
    const work=tx.insert(assignment).values({
      course_id:data.course_id,teacher_id:teacher.userId,title:data.title,question_ids:[report.id],
      start_time:data.opens,end_time:data.closes,total_score:data.score,question_scores:{[report.id]:data.score},
      review_mode:'teacher_review',has_subjective:true,status:'published',
    }).returning().get();
    const members=courseStudentIds(data.course_id).all();
    if (members.length) tx.insert(notification).values(members.map(member=>({
      user_id:member.id,type:'assignment',title:'新实验报告',content:data.title,link:'/student/assignments/'+work.id,
    }))).run();
    return work;
  });
  if (!row) return NextResponse.json({error:'课程已变更，请刷新后重试'}, {status:409});
  saveDb();
  return NextResponse.json({success:true,data:{id:row.id}}, {status:201});
}
