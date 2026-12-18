import { DraftError, saveExamDraft } from '@/services/exam-drafts';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq, desc, inArray, and } from 'drizzle-orm';
import { exam, examEnroll, examAttempt, examGrading, course, classInfo } from '@/storage/database/shared/schema';
import { writeAudit } from '@/lib/audit';

export async function GET(request: NextRequest) {
  const r = await requireAuthWithStatus(request, 'teacher');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const { searchParams } = new URL(request.url);
  const courseId = searchParams.get('course_id');
  const status = searchParams.get('status');

  const filters = [eq(exam.teacher_id, r.user.userId)];
  if (courseId) filters.push(eq(exam.course_id, parseInt(courseId)));
  if (status) filters.push(eq(exam.status, status));

  const exams = await db.select().from(exam).where(and(...filters)).orderBy(desc(exam.created_at)).execute();
  const examIds = exams.map((e) => e.id);

  // 报名/参考统计
  const enrolls = examIds.length
    ? await db.select({ exam_id: examEnroll.exam_id, class_id:examEnroll.class_id, student_id: examEnroll.student_id, enroll_status: examEnroll.enroll_status }).from(examEnroll).where(inArray(examEnroll.exam_id, examIds)).execute()
    : [];
  const attempts = examIds.length
    ? await db.select({ exam_id: examAttempt.exam_id, student_id: examAttempt.student_id, status: examAttempt.status }).from(examAttempt).where(inArray(examAttempt.exam_id, examIds)).execute()
    : [];
  const gradings = examIds.length
    ? await db.select({ exam_id: examGrading.exam_id, student_id: examGrading.student_id, status:examGrading.status }).from(examGrading).where(inArray(examGrading.exam_id, examIds)).execute()
    : [];

  const courseNames = new Map<number, string>();
  if (examIds.length) {
    const cs = await db.select({ id: course.id, name: course.name }).from(course).execute();
    cs.forEach((c) => courseNames.set(c.id, c.name));
  }

  const byExam = exams.map((e) => {
    const enr = enrolls.filter((x) => x.exam_id === e.id);
    const att = attempts.filter((x) => x.exam_id === e.id);
    const grad = gradings.filter((x) => x.exam_id === e.id);
    const submitted = att.filter((x) => x.status === 'submitted' || x.status === 'auto_submitted' || x.status === 'terminated').length;
    const completed = new Map<number,number>();
    for (const g of grad) if (g.status==='completed') completed.set(g.student_id,(completed.get(g.student_id) ?? 0)+1);
    const graded = [...completed.values()].filter(count=>count===(e.question_ids as number[]).length).length;
    return {
      ...e,
      course_name: courseNames.get(e.course_id) || '',
      class_ids:[...new Set(enr.map(r=>r.class_id))],
      enrolled_count: enr.length,
      submitted_count: submitted,
      graded_count: graded,
    };
  });

  const ids=[...new Set(enrolls.flatMap(row=>row.class_id?[row.class_id]:[]))];
  const classes=ids.length?db.select({id:classInfo.id,name:classInfo.name}).from(classInfo).where(inArray(classInfo.id,ids)).all():[];
  return NextResponse.json({ exams: byExam,classes,now:Date.now() });
}

export async function POST(request: NextRequest) {
  const r = await requireAuthWithStatus(request, 'teacher');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  try {
    const row=await saveExamDraft(r.user.userId,await request.json().catch(()=>null));
    writeAudit({operatorId:r.user.userId,operatorName:r.user.username,action:'exam_create',
      targetType:'exam',targetId:row.id,detail:row.title});
    return NextResponse.json({ok:true,id:row.id,question_scores:row.question_scores});
  } catch(error) {
    if(error instanceof DraftError)return NextResponse.json({error:error.message},{status:error.status});
    return NextResponse.json({error:'草稿保存未确认，请刷新列表核对'},{status:500});
  }
}
