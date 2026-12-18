import { and, eq, inArray, isNull, notInArray, or } from 'drizzle-orm';
import { getDb } from '@/storage/database/db';
import { studentCourseIds } from './course-access';
import { answer, assignment, gradingTask, errorBook, exam, knowledgePoint, question } from '@/storage/database/shared/schema';

// 仅补交学生的新一版答卷等候再次发布，保留其他同学已公布的成绩。
export function pendingReleases(studentId?: number) {
  return getDb().select({id:answer.assignment_id}).from(answer).where(and(
    eq(answer.release_pending,true),studentId===undefined?undefined:eq(answer.student_id,studentId),
  ));
}

export function hasPendingRelease(assignmentId:number, studentId?:number) {
  return !!getDb().select({id:answer.id}).from(answer).where(and(
    eq(answer.assignment_id,assignmentId),eq(answer.release_pending,true),
    studentId===undefined?undefined:eq(answer.student_id,studentId),
  )).get();
}

export function releasedAnswer() {
  return notInArray(gradingTask.answer_id,getDb().select({id:answer.id}).from(answer).where(eq(answer.release_pending,true)));
}

/** Review data follows the same release flags as the original work. */
export function visibleErrors(studentId: number, errorId?: number) {
  const db = getDb();
  const courses = studentCourseIds(studentId);
  return and(
    eq(errorBook.student_id, studentId),
    or(isNull(errorBook.grading_task_id), inArray(errorBook.grading_task_id,
      db.select({id:gradingTask.id}).from(gradingTask).where(eq(gradingTask.status,'completed')))),
    inArray(errorBook.knowledge_point_id, db.select({ id: knowledgePoint.id }).from(knowledgePoint)
      .where(inArray(knowledgePoint.course_id, courses))),
    or(isNull(errorBook.question_id), inArray(errorBook.question_id,
      db.select({ id: question.id }).from(question).where(inArray(question.course_id, courses)))),
    errorId === undefined ? undefined : eq(errorBook.id, errorId),
    or(isNull(errorBook.assignment_id), inArray(errorBook.assignment_id,
      db.select({ id: assignment.id }).from(assignment).where(and(eq(assignment.grades_published, true), notInArray(assignment.id,pendingReleases(studentId)), inArray(assignment.course_id, courses))))),
    or(isNull(errorBook.exam_id), inArray(errorBook.exam_id,
      db.select({ id: exam.id }).from(exam).where(and(eq(exam.grades_published, true), inArray(exam.course_id, courses))))),
  );
}

export function visibleGrades(studentId:number) {
  return and(eq(gradingTask.status,'completed'), releasedAnswer(), inArray(gradingTask.assignment_id,
    getDb().select({id:assignment.id}).from(assignment).where(and(
      eq(assignment.grades_published,true),inArray(assignment.course_id,studentCourseIds(studentId))
    ))));
}
