import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb } from '@/storage/database/db';
import { answer, errorBook, gradingTask, notification, reviewRecord } from '@/storage/database/shared/schema';
import { syncMasteryFromGrading } from '@/lib/mastery-sync';

type Transaction = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];
type Task = typeof gradingTask.$inferSelect;
type ScoreEdit = { teacher_override_score?: number; teacher_override_comment?: string };

const stagedActions=['pending_revision', 'pending_rule'];

export function currentReviewAnswer(db: Pick<Transaction,'select'>, task: Task) {
  if (task.status!=='completed') return;
  const latest=db.select({id:gradingTask.id}).from(gradingTask).where(and(
    eq(gradingTask.answer_id,task.answer_id),eq(gradingTask.status,'completed')))
    .orderBy(desc(gradingTask.completed_at),desc(gradingTask.id)).get();
  if (latest?.id!==task.id) return;
  const submitted=db.select().from(answer).where(and(eq(answer.id,task.answer_id),
    eq(answer.student_id,task.student_id),eq(answer.assignment_id,task.assignment_id),
    eq(answer.question_id,task.question_id),eq(answer.is_submitted,true),eq(answer.returned,false))).get();
  if (submitted && (submitted.student_answer??'')===(task.student_answer??'') &&
      !(submitted.submitted_at&&task.completed_at&&Date.parse(submitted.submitted_at)>Date.parse(task.completed_at))) return submitted;
}

export function pendingGradeAssignmentIds(db: Pick<Transaction,'select'>, assignmentIds:number[]) {
  if (!assignmentIds.length) return new Set<number>();
  const rows=db.select({id:gradingTask.assignment_id}).from(reviewRecord)
    .innerJoin(gradingTask,eq(gradingTask.id,reviewRecord.grading_task_id))
    .where(and(inArray(gradingTask.assignment_id,assignmentIds),inArray(reviewRecord.action,stagedActions))).all();
  return new Set(rows.map(row=>row.id));
}

export function pendingGradeEdits(db: Pick<Transaction,'select'>, assignmentId: number, studentId?: number) {
  return db.select({ record: reviewRecord, task: gradingTask }).from(reviewRecord)
    .innerJoin(gradingTask,eq(gradingTask.id,reviewRecord.grading_task_id))
    .where(and(eq(gradingTask.assignment_id,assignmentId),
      studentId===undefined?undefined:eq(gradingTask.student_id,studentId),inArray(reviewRecord.action,stagedActions)))
    .orderBy(desc(reviewRecord.id)).all();
}

export function stageGradeEdit(tx: Transaction, task: Task, reviewerId: number, data: ScoreEdit, rule=false) {
  const previous=tx.select().from(reviewRecord).where(and(eq(reviewRecord.grading_task_id,task.id),
    inArray(reviewRecord.action,stagedActions))).orderBy(desc(reviewRecord.id)).get();
  const score=data.teacher_override_score ?? previous?.final_score ?? task.teacher_override_score;
  const comment=data.teacher_override_comment ?? previous?.comment ?? task.teacher_override_comment;
  if (previous && previous.final_score===score && previous.comment===comment && (!rule||previous.action==='pending_rule')) return true;
  if (previous) tx.update(reviewRecord).set({action:'revision_superseded'}).where(eq(reviewRecord.id,previous.id)).run();
  if (score===task.teacher_override_score && (comment??'')===(task.teacher_override_comment??'')) return false;
  tx.insert(reviewRecord).values({
    grading_task_id:task.id, reviewer_id:reviewerId, reviewer_role:'teacher',
    action:rule?'pending_rule':'pending_revision', ai_score:task.total_score, final_score:score, comment,
  }).run();
  return true;
}

export function applyGradeEdit(tx: Transaction, task: Task, reviewerId: number, data: ScoreEdit, title?: string) {
  const scoreChanged=data.teacher_override_score!==undefined&&data.teacher_override_score!==task.teacher_override_score;
  tx.update(gradingTask)
    .set(data)
    .where(eq(gradingTask.id, task.id))
    .run();

  const finalScore = data.teacher_override_score ?? task.teacher_override_score ?? task.total_score;

  tx.insert(reviewRecord).values({
    grading_task_id: task.id,
    reviewer_id: reviewerId,
    reviewer_role: 'teacher',
    action: 'modify',
    ai_score: task.total_score,
    final_score: finalScore,
    comment: data.teacher_override_comment ?? null,
  }).run();
  // 教师改分后回写掌握度：以确认后的得分为准，保持能力画像与最终成绩一致
  if (scoreChanged && data.teacher_override_score !== (task.teacher_override_score ?? task.total_score)) {
    const finalScore = data.teacher_override_score as number;
    const full = task.full_score;
    const isCorrect = full > 0 ? finalScore / full >= 0.6 : false;
    syncMasteryFromGrading({
      studentId: task.student_id,
      knowledgePointId: task.knowledge_point_id,
      score: finalScore,
      fullScore: full,
      isCorrect,
    });

    // 错题本口径对齐（与 recordGrading / regrade-objective 一致）：
    // 改判为满分 → 移除该题错题，避免改对后废错题滞留；改判为低于满分且已作答 → 确保收录待复习。
    // 仅在有作答时收录（空答只计 0 分不进错题本）。
    if (task.question_id != null) {
      const scope = and(
        eq(errorBook.student_id, task.student_id),
        eq(errorBook.question_id, task.question_id),
        eq(errorBook.assignment_id, task.assignment_id),
      );
      const eb = (tx.select({ id: errorBook.id }).from(errorBook).where(scope).limit(1).all());
      if (finalScore >= full && full > 0) {
        if (eb[0]) tx.delete(errorBook).where(eq(errorBook.id, eb[0].id)).run();
      } else if (task.student_answer?.trim() && !eb[0]) {
        tx.insert(errorBook).values({
          student_id: task.student_id,
          question_id: task.question_id,
          knowledge_point_id: task.knowledge_point_id,
          assignment_id: task.assignment_id,
          grading_task_id: task.id,
          student_answer: task.student_answer || '',
          correct_answer: task.reference_answer ?? '',
          error_type: 'wrong',
          review_status: 'pending',
          review_count: 0,
          next_review_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' '),
        }).run();
      }
    }
  }

  if (title !== undefined) {
    tx.insert(notification).values({
      user_id: task.student_id, type: 'grade', title: '成绩已更新',
      content: '《' + title + '》教师已复核你的作答' + (data.teacher_override_comment ? '：' + data.teacher_override_comment.slice(0,50) : '，快去查看'),
      link: '/student/assignments/' + task.assignment_id,
    }).run();
  }
}
