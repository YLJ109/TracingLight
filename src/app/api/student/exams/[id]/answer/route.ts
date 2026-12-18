import { NextRequest, NextResponse } from 'next/server';
import { answerRevision } from '@/lib/exam-core';
import { getDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq, and } from 'drizzle-orm';
import { examEnroll, exam, examAttempt, examAnswer } from '@/storage/database/shared/schema';
import { saveDb } from '@/storage/database/db';

interface SaveAnswerItem {
  question_id: number;
  student_answer?: string | null;
  marked?: boolean;
  duration_ms?: number;
  revise_count?: number;
}

/** 保存作答（草稿，仅进行中的 attempt；提交后只读禁止修改） */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'student');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const examId = parseInt((await params).id);

  const body = await request.json().catch(() => null);
  if (!body || !Array.isArray(body.answers)) return NextResponse.json({ error: '参数错误' }, { status: 400 });

  const attempt = (await db.select().from(examAttempt).where(and(eq(examAttempt.exam_id, examId), eq(examAttempt.student_id, r.user.userId))).execute())[0];
  if (!attempt) return NextResponse.json({ error: '请先开始考试' }, { status: 403 });
  if (body.attempt_id !== undefined && body.attempt_id !== attempt.id)
    return NextResponse.json({error:'考次已变更，请重新进入考试'},{status:409});
  if (attempt.status !== 'in_progress') return NextResponse.json({ error: '考试已结束，无法修改作答' }, { status: 403 });
  // 服务器权威 deadline 校验
  if (!(Date.parse(attempt.deadline) > Date.now())) {
    return NextResponse.json({ error: '考试超时，作答已锁定' }, { status: 403 });
  }

  const paper = db.select().from(exam).where(eq(exam.id, examId)).get();
  const roster=db.select().from(examEnroll).where(eq(examEnroll.id,attempt.enroll_id)).get();
  if(!paper||paper.status==='closed'||paper.status==='draft'||!roster||roster.allow===false||roster.enroll_status==='absent')
    return NextResponse.json({error:'考试已关闭或名单已变化'},{status:403});
  if (body.answers.some((a:SaveAnswerItem)=>!a || (a.student_answer!=null&&typeof a.student_answer!=='string')||
      (a.marked!=null&&typeof a.marked!=='boolean')))
    return NextResponse.json({error:'答卷格式无效'},{status:400});
  const allowed = new Set((paper?.question_ids as number[]) ?? []);
  if (body.answers.some((item: SaveAnswerItem) => !allowed.has(item?.question_id))) {
    return NextResponse.json({ error: '题目不属于此试卷' }, { status: 400 });
  }
  const revision=answerRevision(db.select({saved_at:examAnswer.saved_at}).from(examAnswer).where(eq(examAnswer.attempt_id,attempt.id)).all());
  if(body.revision!==undefined && body.revision!==revision)
    return NextResponse.json({error:'其他窗口已保存更新，请核对后重新进入考试'},{status:409});
  const now = new Date(Math.max(Date.now(),revision+1)).toISOString();
  const saved=db.transaction(tx => {
    const current=tx.select().from(examAttempt).where(eq(examAttempt.id,attempt.id)).get();
    if(current?.status!=='in_progress'||Date.parse(current.deadline)<=Date.now())return false;
    for (const item of body.answers as SaveAnswerItem[]) {
      if (!item.question_id) continue;
      const existing = (tx.select().from(examAnswer)
        .where(and(eq(examAnswer.attempt_id, attempt.id), eq(examAnswer.question_id, item.question_id))).all())[0];
      const studentAnswer = (item.student_answer ?? existing?.student_answer ?? '').trim();
      if (existing) {
        tx.update(examAnswer).set({
          student_answer: item.student_answer ?? existing.student_answer,
          is_answered: studentAnswer.length > 0,
          marked: item.marked ?? existing.marked,
          revise_count: (item.revise_count ?? 0) + (existing.revise_count || 0),
          duration_ms: (item.duration_ms ?? 0) + (existing.duration_ms || 0),
          saved_at: now,
        }).where(eq(examAnswer.id, existing.id)).run();
      } else {
        tx.insert(examAnswer).values({
          attempt_id: attempt.id, exam_id: examId, student_id: attempt.student_id, question_id: item.question_id,
          student_answer: item.student_answer ?? '', is_answered: studentAnswer.length > 0,
          marked: item.marked ?? false, revise_count: item.revise_count ?? 0, duration_ms: item.duration_ms ?? 0,
          saved_at: now,
        }).run();
      }
    }
    return true;
  });
  if(!saved)return NextResponse.json({error:'答卷已锁定'},{status:409});
  saveDb();

  return NextResponse.json({ ok:true,saved_at:now,deadline:attempt.deadline,now:Date.now() });
}