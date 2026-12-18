import { getDb } from '@/storage/database/db';
import { eq, and, inArray, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { examAttempt, exam, examAnswer, examGrading, question } from '@/storage/database/shared/schema';
import { answerRevision } from '@/lib/exam-core';

export const examSubmissionAnswers = z.array(z.object({
  question_id: z.number().int().positive(), student_answer: z.string(), marked: z.boolean().optional(),
}));

/** 作答、交卷和待批记录必须一起提交。后台只消费已提交的快照。 */
export async function finalizeExamSubmission(
  attemptId: number, via: string, answersToSave: z.infer<typeof examSubmissionAnswers> = [], forcedRevision?: number,
  deadlineGuard?: SQL,
): Promise<{ submitted: boolean; reason?: string; usedSavedAnswers?: boolean }> {
  const db = getDb();

  const now = new Date().toISOString();
  const status = via === 'terminate' ? 'terminated' : via === 'exceed' ? 'auto_submitted' : 'submitted';
  return db.transaction(tx => {
    const row = tx.update(examAttempt)
      .set({ status, submitted_at: now, submitted_via: via, updated_at: now })
      .where(and(eq(examAttempt.id, attemptId), eq(examAttempt.status, 'in_progress'), deadlineGuard))
      .returning().get();
    if (!row) return { submitted:false, reason:'答卷已提交，请刷新查看状态' };
    const paper = tx.select().from(exam).where(eq(exam.id, row.exam_id)).get();
    if (!paper || paper.grades_published) throw new Error('EXAM_NOT_GRADABLE');
    const ids = new Set(paper.question_ids as number[]);
    const scores = (paper.question_scores as Record<number, number>) ?? {};
    const questions = tx.select().from(question).where(inArray(question.id, [...ids])).all();
    if (!ids.size || questions.length !== ids.size) throw new Error('INCOMPLETE_EXAM');
    const stored = new Map(tx.select().from(examAnswer).where(eq(examAnswer.attempt_id,row.id)).all()
      .map(answer => [answer.question_id, answer]));
    // 超限交卷不能因为其他窗口保存了新版本而解锁。冲突或到点时只交服务器已确认的作答。
    const current = forcedRevision === undefined || answerRevision([...stored.values()]) === forcedRevision;
    const accept = !deadlineGuard && current && Date.parse(row.deadline)>Date.now() && paper.status!=='closed';
    const updates = accept ? answersToSave : [];
    const supplied = new Map(updates.map(answer => [answer.question_id, answer]));
    if (supplied.size !== updates.length || updates.some(a=>!ids.has(a.question_id))) throw new Error('INVALID_EXAM_QUESTION');

    const tasks = questions.map(q => {
      const item = supplied.get(q.id);
      const previous = stored.get(q.id);
      let answer = previous;
      if (!previous || (item && (item.student_answer !== previous.student_answer || !!item.marked !== previous.marked))) {
        const value = item?.student_answer ?? '';
        const values = { student_answer:value, is_answered:!!value.trim(), marked:item?.marked ?? false, saved_at:now };
        answer = tx.insert(examAnswer).values({
          attempt_id:row.id, exam_id:paper.id, student_id:row.student_id, question_id:q.id, ...values,
        }).onConflictDoUpdate({
          target:[examAnswer.attempt_id,examAnswer.question_id], set:values,
        }).returning().get();
      }
      if (!answer) throw new Error('MISSING_EXAM_ANSWER');
      const empty = !answer.student_answer?.trim();
      return {
        answer_id:answer.id, exam_id:paper.id, student_id:row.student_id, question_id:q.id,
        knowledge_point_id:q.knowledge_point_id, full_score:scores[q.id] ?? q.default_score ?? 10,
        question_type:q.question_type, reference_answer:q.answer, student_answer:answer.student_answer,
        status:empty ? 'completed' : 'queued', total_score:empty ? 0 : null,
        error_type:empty ? 'empty' : null, completed_at:empty ? now : null,
      };
    });
    for (let i=0; i<tasks.length; i+=40) tx.insert(examGrading).values(tasks.slice(i,i+40)).run();
    return { submitted:true, usedSavedAnswers: !accept && answersToSave.length > 0 };
  });
}
