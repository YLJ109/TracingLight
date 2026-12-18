import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq, and } from 'drizzle-orm';
import { exam, examAttempt, examEnroll } from '@/storage/database/shared/schema';
import { defaultProctorConfig } from '@/lib/exam-core';

/** face_verified 仅记录浏览器上报的单人入镜结果，不代表核实身份。 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'student');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const examId = Number((await params).id);
  const report = await request.json().catch(()=>null);

  const attempt = db.select().from(examAttempt).where(and(eq(examAttempt.exam_id, examId), eq(examAttempt.student_id, r.user.userId))).get();
  if (!attempt) return NextResponse.json({ error: '请先开始考试' }, { status: 403 });

  if (attempt.face_strategy === 'skipped') {
    return NextResponse.json({ error: '本次作答已跳过摄像头' }, { status: 409 });
  }
  const paper=db.select().from(exam).where(eq(exam.id,examId)).get();
  const roster=db.select().from(examEnroll).where(and(eq(examEnroll.id,attempt.enroll_id),
    eq(examEnroll.exam_id,examId),eq(examEnroll.student_id,r.user.userId))).get();
  const policy=(paper?.proctor_config ?? defaultProctorConfig()) as {require_face?:boolean};
  if (!paper || !policy.require_face || !roster?.allow || roster.enroll_status==='absent') {
    return NextResponse.json({error:'本场考试无法记录单人检测'},{status:403});
  }
  if (report?.single_person_detected!==true || !Number.isSafeInteger(report?.attempt_id))
    return NextResponse.json({error:'请先完成考前单人检测'},{status:400});
  const now=Date.now();
  if (report.attempt_id!==attempt.id || attempt.status!=='in_progress' || paper.status==='closed' ||
      paper.status==='draft' || paper.grades_published || !(Date.parse(paper.start_at)<=now && Date.parse(attempt.deadline)>now))
    return NextResponse.json({error:'考次已变更，请重新进入考试'},{status:409});
  if (attempt.face_verified) return NextResponse.json({ok:true,verified_at:attempt.face_verified_at});
  const at=new Date(now).toISOString();
  db.update(examAttempt).set({face_verified:true,face_verified_at:at,updated_at:at})
    .where(eq(examAttempt.id,attempt.id)).run();
  saveDb();
  return NextResponse.json({ ok: true, verified_at: at });
}
