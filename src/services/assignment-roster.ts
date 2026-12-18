import { selectedCourseMember } from '@/lib/course-access';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/storage/database/db';
import { user, course, gradingTask, answer } from '@/storage/database/shared/schema';
import { assignmentStats } from '@/lib/assignment-stats';

export function courseRoster(teacherId: number, courseId: number) {
  return getDb().select({ id: user.id, real_name: user.real_name, student_level: user.student_level })
    .from(user).innerJoin(course, eq(user.class_id, course.class_id))
    .where(and(selectedCourseMember(),eq(course.id, courseId), eq(course.teacher_id, teacherId),
      eq(user.is_active, true), eq(user.role, 'student'))).all();
}

export function rosterStats(teacherId: number, courseId: number, assignmentId: number, ids: number[]) {
  const db = getDb();
  const members = courseRoster(teacherId, courseId);
  // Get all answers for this assignment
  const allAnswers = db.select({
    id: answer.id,
    student_id: answer.student_id,
    question_id: answer.question_id,
    returned: answer.returned,
    is_submitted: answer.is_submitted,
  }).from(answer)
    .where(eq(answer.assignment_id, assignmentId))
    .all();

  // Get all gradings for this assignment（仅 completed，避免退回旧行重复计入）
  const allGradings = db.select({
    id: gradingTask.id,
    answer_id: gradingTask.answer_id,
    student_id: gradingTask.student_id,
    question_id: gradingTask.question_id,
    full_score: gradingTask.full_score,
    total_score: gradingTask.total_score,
    teacher_override_score: gradingTask.teacher_override_score,
    completed_at: gradingTask.completed_at,
    status: gradingTask.status,
  }).from(gradingTask)
    .where(and(
      eq(gradingTask.assignment_id, assignmentId),
      eq(gradingTask.status, 'completed'),
    ))
    .all();

  return assignmentStats(members, ids, allAnswers, allGradings);
}
