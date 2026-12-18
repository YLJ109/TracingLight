/**
 * 课程访问权限（跨租户隔离，供讨论区等按课程维度接口复用）
 *
 * - 教师：仅可访问自己授课的课程
 * - 学生：仅可访问自己班级的课程
 * - 管理员：全部课程
 *
 * 统一收敛，避免任一角色查看不属于自己的课程内容。
 */
import { getDb } from '@/storage/database/db';
import { course, user, courseRosterPolicy, courseMember } from '@/storage/database/shared/schema';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { ServerUser } from '@/lib/server-auth';

/**
 * 学生课程作用域解析（单一事实源）
 * 决策 D1：以 DB 行 `user.class_id` 为准；会话 `authUser.classId` 仅作缓存，
 * 不一致时以 DB 值覆盖，杜绝「学情 vs 作业课程数不一致」。
 */
export async function resolveStudentClassId(authUser: ServerUser): Promise<number | null> {
  const db = getDb();
  const row = (await db.select({ class_id: user.class_id }).from(user).where(eq(user.id, authUser.userId)).limit(1).execute())[0];
  return row?.class_id ?? null;
}

// Both outer tables must be joined by class. A manual selection can only narrow that scope.
export function selectedCourseMember() {
  return sql`(not exists (select 1 from course_roster_policy p where p.course_id=${course.id} and p.manual=1)
    or exists (select 1 from course_member cm where cm.course_id=${course.id} and cm.student_id=${user.id}))`;
}

export function hasCustomRoster(courseId:number) {
  return getDb().select({manual:courseRosterPolicy.manual}).from(courseRosterPolicy)
    .where(eq(courseRosterPolicy.course_id,courseId)).get()?.manual ?? false;
}

export function rosterSelections(courseIds:number[]) {
  const db = getDb();
  const selections = new Map<number,Set<number>>();
  if (!courseIds.length) return selections;
  const manual = db.select({id:courseRosterPolicy.course_id}).from(courseRosterPolicy)
    .where(and(inArray(courseRosterPolicy.course_id,courseIds),eq(courseRosterPolicy.manual,true))).all();
  for (const row of manual) selections.set(row.id,new Set());
  if (selections.size) {
    for (const member of db.select().from(courseMember).where(inArray(courseMember.course_id,[...selections.keys()])).all())
      selections.get(member.course_id)?.add(member.student_id);
  }
  return selections;
}

export function courseStudentIds(courseId:number) {
  return getDb().select({id:user.id}).from(user).innerJoin(course,eq(user.class_id,course.class_id))
    .where(and(eq(course.id,courseId),eq(user.role,'student'),eq(user.is_active,true),selectedCourseMember()));
}

/** 可直接嵌入其他查询，避免权限检查与数据读取之间发生转班。 */
export function studentCourseIds(studentId: number) {
  return getDb().select({ id: course.id }).from(course)
    .innerJoin(user, eq(user.class_id, course.class_id))
    .where(and(eq(user.id, studentId), eq(user.role, 'student'), eq(user.is_active, true), selectedCourseMember()));
}

/** 判断当前用户是否有权访问指定课程 */
export async function canAccessCourse(authUser: ServerUser, courseId: number): Promise<boolean> {
  const db = getDb();
  if (authUser.role === 'admin') return true;
  if (authUser.role==='student') {
    return !!db.select({id:course.id}).from(course)
      .where(and(eq(course.id,courseId),inArray(course.id,studentCourseIds(authUser.userId)))).get();
  }
  const row = (await db.select().from(course).where(eq(course.id, courseId)).limit(1).execute())[0];
  if (!row) return false;
  if (authUser.role === 'teacher') return row.teacher_id === authUser.userId;
  return false;
}

/** 返回当前用户有权访问的全部课程 ID（讨论区列表用） */
export async function getAccessibleCourseIds(authUser: ServerUser): Promise<number[]> {
  const db = getDb();
  if (authUser.role === 'admin') {
    return (await db.select({ id: course.id }).from(course).execute()).map((r) => r.id);
  }
  if (authUser.role === 'teacher') {
    return (await db.select({ id: course.id }).from(course).where(eq(course.teacher_id, authUser.userId)).execute()).map((r) => r.id);
  }
  if (authUser.role === 'student') {
    return studentCourseIds(authUser.userId).all().map(row => row.id);
  }
  return [];
}

/** 解析用户可见名（学生/教师统一显示真实姓名，附带角色标识） */
export async function resolveAuthorInfo(authorId: number): Promise<{ name: string; role: string }> {
  const db = getDb();
  const row = (await db.select({ real_name: user.real_name, role: user.role }).from(user).where(eq(user.id, authorId)).limit(1).execute())[0];
  return {
    name: row?.real_name || '未知用户',
    role: row?.role || 'student',
  };
}