import { getDb } from '@/storage/database/db';
import { errorBook, examGrading, question, knowledgePoint } from '@/storage/database/shared/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { computeGrade } from '@/services/grading.service';
import { gradeObjectiveQuestion } from './objective-grading';
import { syncMasteryFromGrading } from './mastery-sync';
import type { UsageContext } from '@/services/model-usage';

export interface GradableQuestion {
  id: number;
  question_type: string;
  content: string;
  answer: string;
  knowledge_point_id: number;
  default_score: number;
  options?: unknown;
}

type Grade = typeof examGrading.$inferSelect;

/** 自动批改和教师重试共用同一计分逻辑。AI 建议须由教师确认。 */
export async function gradeExamQuestion(g: Grade, origin: Pick<UsageContext,'actor'|'courseId'>) {
  const db = getDb();
  const q = db.select().from(question).where(eq(question.id,g.question_id)).get();
  if (!q || q.course_id !== origin.courseId || q.question_type !== g.question_type ||
      q.answer !== g.reference_answer || q.knowledge_point_id !== g.knowledge_point_id) {
    throw new Error('EXAM_QUESTION_CHANGED');
  }
  const answer = g.student_answer ?? '';
  const full = g.full_score;
  const rule = gradeObjectiveQuestion(g.question_type,q.answer,answer,full);
  const point = rule ? undefined : db.select({name:knowledgePoint.name}).from(knowledgePoint)
    .where(eq(knowledgePoint.id,g.knowledge_point_id)).get();
  const result = await computeGrade(q, answer, point?.name ?? '', undefined, null, full, {feature:'exam', ...origin});
  const score = result.total_score;
  if (!Number.isFinite(score) || score<0 || score>full) throw new Error('INVALID_EXAM_SCORE');
  const confirmed = !!rule && g.status === 'queued';
  const correct = score>=full;
  return db.transaction(tx=>{
    // 题目变化、人工给分或其他任务已完成时放弃旧结果。
    const current = tx.select().from(question).where(eq(question.id,q.id)).get();
    if (JSON.stringify(current)!==JSON.stringify(q)) throw new Error('EXAM_QUESTION_CHANGED');
    const updated = tx.update(examGrading).set({
      status:confirmed?'completed':'pending', completed_at:confirmed?new Date().toISOString():null,
      total_score:score, overall_comment:result.overall_comment || null,
      dimension_scores:result.dimension_scores, annotations:result.annotations,
      unmastered_knowledge_ids:result.unmastered_knowledge_ids?.length ? result.unmastered_knowledge_ids : correct?[]:[g.knowledge_point_id],
      error_type:result.error_type || null, ai_generated_probability:result.ai_generated_probability ?? null,
    }).where(and(eq(examGrading.id,g.id),eq(examGrading.status,g.status ?? 'pending'),
      eq(examGrading.answer_id,g.answer_id),eq(examGrading.student_answer,answer),
      isNull(examGrading.teacher_override_score))).returning({id:examGrading.id}).get();
    if (updated && confirmed) {
      syncMasteryFromGrading({studentId:g.student_id,knowledgePointId:g.knowledge_point_id,score,fullScore:full,isCorrect:correct});
      if (!correct && !isEmptyAnswer(answer)) recordErrorBook(g.exam_id,g.student_id,q,answer,result.error_type || 'wrong');
    }
    return !!updated;
  });
}

function isEmptyAnswer(a: string): boolean {
  const t = (a || '').trim();
  return t === '' || ['不知道', '不会', '不懂', '无', '略', '-'].includes(t);
}

// 成绩发布后，学生在错题本按需生成解析。保存判分结果不依赖模型调用。
export function recordErrorBook(examId:number, studentId:number, question:Pick<GradableQuestion,'id'|'knowledge_point_id'|'content'|'answer'>, studentAnswer:string, errorType:string) {
  const db = getDb();
  const exist = db.select({id:errorBook.id}).from(errorBook).where(and(
    eq(errorBook.student_id,studentId),eq(errorBook.exam_id,examId),eq(errorBook.question_id,question.id),
  )).get();
  if (exist) {
    db.update(errorBook).set({student_answer:studentAnswer,error_type:errorType}).where(eq(errorBook.id,exist.id)).run();
    return;
  }
  db.insert(errorBook).values({
    student_id:studentId, question_id:question.id, knowledge_point_id:question.knowledge_point_id,
    content:question.content, student_answer:studentAnswer, correct_answer:question.answer,
    error_type:errorType, review_status:'pending', exam_id:examId,
    next_review_at:new Date(Date.now()+86400000).toISOString().slice(0,19).replace('T',' '),
  }).run();
}
