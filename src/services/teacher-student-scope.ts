import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { studentCourseIds } from '@/lib/course-access';
import { getDb } from '@/storage/database/db';
import { assignment, course, errorBook, knowledgePoint } from '@/storage/database/shared/schema';

// 教师与该学生当前共有的课程。只同班、已退选或已停用的学生没有访问授权。
export function teacherStudentScope(teacherId: number, studentId: number) {
  const db = getDb();
  const courses = db.select({ id: course.id, name: course.name }).from(course)
    .where(and(eq(course.teacher_id, teacherId), inArray(course.id, studentCourseIds(studentId)))).all();
  if (!courses.length) return null;
  const courseIds = courses.map(c => c.id);
  const works = db.select({ id: assignment.id }).from(assignment).where(and(
    eq(assignment.teacher_id, teacherId), inArray(assignment.course_id, courseIds),
    inArray(assignment.status, ['published', 'closed']),
  ));
  const points = db.select({ id: knowledgePoint.id }).from(knowledgePoint)
    .where(inArray(knowledgePoint.course_id, courseIds));
  const errors = and(eq(errorBook.student_id, studentId), inArray(errorBook.knowledge_point_id, points),
    or(isNull(errorBook.assignment_id), inArray(errorBook.assignment_id, works)));
  return { courses, courseIds, works, points, errors };
}
