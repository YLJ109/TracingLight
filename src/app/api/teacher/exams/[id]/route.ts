import { DraftError, saveExamDraft } from '@/services/exam-drafts';
import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq, inArray } from 'drizzle-orm';
import { exam, examEnroll, user, classInfo, course, question } from '@/storage/database/shared/schema';
import { normalizeOptions } from '@/lib/exam-core';
import { writeAudit } from '@/lib/audit';

async function getExam(db: any, id: number) {
  return (await db.select().from(exam).where(eq(exam.id, id)).execute())[0];
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'teacher');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const id = parseInt((await params).id);
  const row = await getExam(db, id);
  if (!row) return NextResponse.json({ error: '考试不存在' }, { status: 404 });
  if (row.teacher_id !== r.user.userId) return NextResponse.json({ error: '无权限' }, { status: 403 });

  const enrolls = await db.select({
    student_id: examEnroll.student_id, class_id: examEnroll.class_id, enroll_status: examEnroll.enroll_status,
  }).from(examEnroll).where(eq(examEnroll.exam_id, id)).execute();
  const studentIds = enrolls.map((e: any) => e.student_id);
  const students = studentIds.length
    ? await db.select({ id: user.id, real_name: user.real_name, username: user.username, class_id: user.class_id }).from(user).where(inArray(user.id, studentIds)).execute()
    : [];
  const classNames = new Map<number, string>();
  (await db.select({ id: classInfo.id, name: classInfo.name }).from(classInfo).execute()).forEach((c: any) => classNames.set(c.id, c.name));

  const courseName = (await db.select({ name: course.name }).from(course).where(eq(course.id, row.course_id)).execute())[0]?.name || '';

  const questions: any[] = [];
  for (const qid of (row.question_ids as number[])) {
    const q = (await db.select({ id: question.id, question_type: question.question_type, difficulty: question.difficulty, content: question.content, options: question.options, knowledge_point_id: question.knowledge_point_id }).from(question).where(eq(question.id, qid)).execute())[0];
    if (q) questions.push({ ...q, options: normalizeOptions(q.options) });
  }

  return NextResponse.json({
    exam: { ...row, course_name: courseName },
    students: students.map((s: any) => ({ ...s, class_name: classNames.get(s.class_id) || '' })),
    questions,
  });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'teacher');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  try {
    const row=await saveExamDraft(r.user.userId,await request.json().catch(()=>null),Number((await params).id));
    writeAudit({operatorId:r.user.userId,operatorName:r.user.username,action:'exam_update',
      targetType:'exam',targetId:row.id,detail:row.title});
    return NextResponse.json({ok:true,id:row.id,question_scores:row.question_scores});
  } catch(error) {
    if(error instanceof DraftError)return NextResponse.json({error:error.message},{status:error.status});
    return NextResponse.json({error:'草稿保存未确认，请刷新列表核对'},{status:500});
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'teacher');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const id = parseInt((await params).id);
  const row = await getExam(db, id);
  if (!row) return NextResponse.json({ error: '考试不存在' }, { status: 404 });
  if (row.teacher_id !== r.user.userId) return NextResponse.json({ error: '无权限' }, { status: 403 });
  if (row.status!=='draft') return NextResponse.json({error:'只允许删除草稿'},{status:409});
  db.transaction(tx=>{
    tx.delete(examEnroll).where(eq(examEnroll.exam_id,id)).run();
    tx.delete(exam).where(eq(exam.id,id)).run();
  });
  saveDb();

  // 删除考试埋点（静默，失败不影响响应）
  try {
    writeAudit({
      operatorId: r.user.userId,
      operatorName: r.user.username,
      action: 'exam_delete',
      targetType: 'exam',
      targetId: id,
      detail: `删除考试「${String(row.title).slice(0, 50)}」`,
    });
  } catch (auditErr) {
    console.error('Exam delete audit error:', auditErr);
  }

  return NextResponse.json({ ok: true });
}
