import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq, and } from 'drizzle-orm';
import { answerRevision } from '@/lib/exam-core';
import { exam, examAnswer, examAttempt, examEnroll } from '@/storage/database/shared/schema';
import { examSubmissionAnswers, finalizeExamSubmission } from '@/lib/exam-submit';
import { writeAudit } from '@/lib/audit';
import { saveDb } from '@/storage/database/db';

function existingReceipt(attempt: typeof examAttempt.$inferSelect, expected: unknown) {
  if (expected !== attempt.id || !attempt.submitted_at ||
      !['submitted','auto_submitted','terminated'].includes(attempt.status ?? '')) return null;
  return NextResponse.json({ok:true,submitted_at:attempt.submitted_at});
}

/** 学生交卷：保存剩余作答并最终化成绩。 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'student');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const examId = parseInt((await params).id);

  const attempt = (await db.select().from(examAttempt).where(and(eq(examAttempt.exam_id, examId), eq(examAttempt.student_id, r.user.userId))).execute())[0];
  if (!attempt) return NextResponse.json({ error: '请先开始考试' }, { status: 403 });
  const payload = request.body ? await request.json().catch(() => null) : { answers: [] };
  if (payload?.attempt_id !== undefined && payload.attempt_id !== attempt.id)
    return NextResponse.json({error:'考次已变更，请重新进入考试'},{status:409});
  if (attempt.status !== 'in_progress')
    return existingReceipt(attempt,payload?.attempt_id) ?? NextResponse.json({ error: '考试已交卷' }, { status: 400 });
  const parsed = z.object({ answers: examSubmissionAnswers }).safeParse(payload);
  if (!parsed.success) return NextResponse.json({ error: '答卷格式无效' }, { status: 400 });
  if (new Set(parsed.data.answers.map(a=>a.question_id)).size!==parsed.data.answers.length)
    return NextResponse.json({error:'题目重复'},{status:400});
  const paper=db.select().from(exam).where(eq(exam.id,examId)).get();
  if (!paper || paper.status==='draft' || paper.status==='closed' || paper.grades_published)
    return NextResponse.json({error:'本场考试已停止接收答卷'},{status:409});
  const roster=db.select().from(examEnroll).where(eq(examEnroll.id,attempt.enroll_id)).get();
  if(!roster||roster.allow===false||roster.enroll_status==='absent')return NextResponse.json({error:'请核对考试名单'},{status:403});
  const version=answerRevision(db.select({saved_at:examAnswer.saved_at}).from(examAnswer).where(eq(examAnswer.attempt_id,attempt.id)).all());
  if(payload.revision!==undefined && payload.revision!==version && Date.parse(attempt.deadline)>Date.now())
    return NextResponse.json({error:'答卷已更新，请核对其他窗口的作答后再交卷'},{status:409});
  const allowed=new Set((paper?.question_ids as number[])??[]);
  if(parsed.data.answers.some(q=>!allowed.has(q.question_id)))return NextResponse.json({error:'题目不属于此试卷'},{status:400});
  const expired = Date.parse(attempt.deadline) <= Date.now();
  const res = await finalizeExamSubmission(attempt.id, expired ? 'exceed' : 'manual', parsed.data.answers);
  if (!res.submitted) {
    const current=db.select().from(examAttempt).where(eq(examAttempt.id,attempt.id)).get();
    return (current && existingReceipt(current,payload?.attempt_id)) ??
      NextResponse.json({ error: res.reason || '交卷失败' }, { status: 400 });
  }

  // 学生交卷埋点（静默，失败不影响响应）
  try {
    await writeAudit({
      operatorId: r.user.userId,
      operatorName: r.user.username,
      action: 'exam_submit',
      targetType: 'exam',
      targetId: examId,
      detail: '学生提交考试答卷',
    });
  } catch (auditErr) {
    console.error('Exam submit audit error:', auditErr);
  }

  saveDb();
  return NextResponse.json({ ok: true, submitted_at: new Date().toISOString() });
}
