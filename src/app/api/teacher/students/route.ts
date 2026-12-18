import { courseStudentIds } from '@/lib/course-access';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq, and, inArray } from 'drizzle-orm';
import { user, course } from '@/storage/database/shared/schema';
import { getTeacherStudentIds } from '@/lib/teacher-scope';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, status } = await requireAuthWithStatus(request, 'teacher');
    if (!authUser) return NextResponse.json({ error: status === 403 ? '权限不足' : '未登录' }, { status });
    const db = getDb();
    const { searchParams } = new URL(request.url);
    const level = searchParams.get('level');

    // 跨租户隔离：仅返回当前教师授课班级下的学生
    const ids = await getTeacherStudentIds(authUser.userId);
    const filters = [eq(user.role, 'student'), eq(user.is_active, true), inArray(user.id,ids)];
    if (searchParams.has('course_id')) {
      const courseId=Number(searchParams.get('course_id'));
      if (!Number.isSafeInteger(courseId) || courseId<=0)
        return NextResponse.json({error:'无效课程'},{status:400});
      const own=db.select({classId:course.class_id}).from(course)
        .where(and(eq(course.id,courseId),eq(course.teacher_id,authUser.userId))).get();
      if (!own?.classId) return NextResponse.json({error:'无权查看此课程名单'},{status:403});
      filters.push(inArray(user.id,courseStudentIds(courseId)));
    }
    if (level && level !== 'all') {
      filters.push(eq(user.student_level, level));
    }

    // 显式列选择，绝不返回 password 哈希
    const data = await db.select({
      id: user.id,
      username: user.username,
      real_name: user.real_name,
      class_id: user.class_id,
      student_level: user.student_level,
      avatar_url: user.avatar_url,
      is_active: user.is_active,
      created_at: user.created_at,
    }).from(user)
      .where(and(...filters))
      .orderBy(user.id)
      .execute();

    return NextResponse.json({ success: true, data });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === "number") return e as NextResponse;
    console.error('Get students error:', e);
    return NextResponse.json({ error: '获取学生列表失败' }, { status: 500 });
  }
}
