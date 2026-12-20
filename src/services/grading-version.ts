import { createHash } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '@/storage/database/db';
import { answer, assignment, gradingTask, question, gradingConfig, user, course } from '@/storage/database/shared/schema';
import { pendingGradeEdits } from './grade-review';

type Reader = Pick<ReturnType<typeof getDb>, 'select'>;

export function gradingVersion(db: Reader, assignmentId: number, studentId: number, questionId?: number): string {
  const work = db.select().from(assignment).where(eq(assignment.id, assignmentId)).get();
  if (!work) throw new Error('ASSIGNMENT_MISSING');
  const teacher = db.select().from(user).where(eq(user.id, work.teacher_id)).get();
  const learner = db.select().from(user).where(eq(user.id, studentId)).get();
  const teaching = db.select().from(course).where(eq(course.id, work.course_id)).get();
  const answers = db.select().from(answer).where(and(eq(answer.assignment_id, assignmentId), eq(answer.student_id, studentId))).all()
    .filter(row => questionId === undefined || row.question_id === questionId).sort((a, b) => a.id - b.id);
  const questions = db.select().from(question).where(inArray(question.id, (work.question_ids as number[]) || [])).all()
    .filter(row => questionId === undefined || row.id === questionId).sort((a, b) => a.id - b.id);
  const rules = db.select().from(gradingConfig).where(eq(gradingConfig.teacher_id, work.teacher_id)).all().sort((a, b) => a.id - b.id);
  return createHash('sha256').update(JSON.stringify({ work, teaching,
    teacher: teacher && { id: teacher.id, role: teacher.role, active: teacher.is_active },
    learner: learner && { id: learner.id, role: learner.role, active: learner.is_active, classId: learner.class_id },
    answers, questions, rules })).digest('hex');
}

export function currentGrades(db: Reader, assignmentId: number, studentId: number, questionId: number): string {
  return JSON.stringify(db.select().from(gradingTask).where(and(
    eq(gradingTask.assignment_id, assignmentId), eq(gradingTask.student_id, studentId), eq(gradingTask.question_id, questionId),
  )).all().sort((a, b) => a.id - b.id));
}

export function gradingReviewRevision(db: Reader, assignmentId: number, studentId: number, questionId: number): string {
  return createHash('sha256')
    .update(gradingVersion(db, assignmentId, studentId, questionId))
    .update(currentGrades(db, assignmentId, studentId, questionId))
    .update(JSON.stringify(pendingGradeEdits(db,assignmentId,studentId)
      .filter(({task})=>task.question_id===questionId).map(({record})=>record)))
    .digest('hex');
}
