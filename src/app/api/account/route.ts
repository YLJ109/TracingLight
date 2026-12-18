import { NextRequest, NextResponse } from 'next/server';
import { isLocale } from '@/i18n/catalog';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { user as userTable, classInfo, course, gradingTask, errorBook } from '@/storage/database/shared/schema';
import { eq, and, sql, inArray, countDistinct } from 'drizzle-orm';
import { studentCourseIds } from '@/lib/course-access';
import { visibleErrors, visibleGrades } from '@/lib/visible-errors';

/**
 * 个人中心账户信息
 * GET  /api/account:  返回当前登录用户资料 + 班级/导师 + 学习摘要（学生端）
 * PATCH /api/account: 更新资料（真实姓名、学生层级、头像）
 */
export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth(request);
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();

    const my = (await db.select()
      .from(userTable)
      .where(eq(userTable.id, authUser.userId))
      .limit(1)
      .execute())[0];
    if (!my) return NextResponse.json({ error: '用户不存在' }, { status: 404 });

    // 班级名
    let className = null;
    let advisor: Array<{ id: number; name: string; username: string }> = [];
    if (my.class_id) {
      className = (await db.select({ name: classInfo.name }).from(classInfo)
        .where(eq(classInfo.id, my.class_id)).limit(1).execute())[0]?.name || null;

      if (my.role === 'student') {
        advisor = db.selectDistinct({ id: userTable.id, name: userTable.real_name, username: userTable.username })
          .from(course).innerJoin(userTable, eq(userTable.id, course.teacher_id))
          .where(and(inArray(course.id, studentCourseIds(my.id)),
            eq(userTable.role, 'teacher'), eq(userTable.is_active, true)))
          .orderBy(userTable.id).all();
      }
    }

    let stats = null;
    if (my.role === 'student') {
      const {completed,earned,possible} = db.select({
        completed: countDistinct(gradingTask.assignment_id),
        earned: sql<number>`coalesce(sum(coalesce(${gradingTask.teacher_override_score}, ${gradingTask.total_score}, 0)), 0)`,
        possible: sql<number>`coalesce(sum(${gradingTask.full_score}), 0)`,
      }).from(gradingTask).where(and(eq(gradingTask.student_id, my.id), visibleGrades(my.id))).get()!;
      const {totalErrors,masteredErrors} = db.select({
        totalErrors: sql<number>`count(*)`,
        masteredErrors: sql<number>`count(case when ${errorBook.review_status} = 'mastered' then 1 end)`,
      }).from(errorBook).where(visibleErrors(my.id)).get()!;
      const avgScore = possible > 0 ? Math.round((earned / possible) * 1000) / 10 : 0;
      stats = { completedAssignments: completed, totalErrors, masteredErrors, avgScore };
    }

    return NextResponse.json({
      success: true,
      data: {
        user: {
          id: my.id,
          username: my.username,
          real_name: my.real_name,
          role: my.role,
          student_level: my.student_level,
          ui_locale: my.ui_locale,
          avatar_url: my.avatar_url,
          created_at: my.created_at,
        },
        className,
        advisor,
        stats,
      },
    });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Get account error:', e);
    return NextResponse.json({ error: '获取账户信息失败' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const authUser = await requireAuth(request);
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();
    const body = await request.json().catch(() => ({}));

    if (!body || typeof body!=='object' || Array.isArray(body)) return NextResponse.json({error:'参数错误'},{status:400});
    const patch: Partial<typeof userTable.$inferSelect> = {};
    if ('ui_locale' in body) {
      if (!isLocale(body.ui_locale)) return NextResponse.json({error:'不支持的界面语言'},{status:400});
      patch.ui_locale=body.ui_locale;
    }
    if (typeof body.real_name === 'string') {
      const name = body.real_name.trim();
      if (name.length < 2 || name.length > 20) {
        return NextResponse.json({ error: '姓名长度须在 2-20 个字符之间' }, { status: 400 });
      }
      patch.real_name = name;
    }
    if (typeof body.student_level === 'string') {
      if (!['top', 'medium', 'weak'].includes(body.student_level)) {
        return NextResponse.json({ error: '非法的学生层级' }, { status: 400 });
      }
      patch.student_level = body.student_level;
    }
    if (typeof body.avatar_url === 'string' && body.avatar_url.length > 0) {
      if (body.avatar_url.length > 500) {
        return NextResponse.json({ error: '头像链接过长' }, { status: 400 });
      }
      patch.avatar_url = body.avatar_url;
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: '没有需要更新的字段' }, { status: 400 });
    }

    await db.update(userTable)
      .set(patch)
      .where(eq(userTable.id, authUser.userId))
      .execute();

    saveDb();
    const updated = (await db.select().from(userTable).where(eq(userTable.id, authUser.userId)).limit(1).execute())[0];
    return NextResponse.json({
      success: true,
      user: {
        id: updated.id,
        username: updated.username,
        real_name: updated.real_name,
        role: updated.role,
        student_level: updated.student_level,
        ui_locale: updated.ui_locale,
        avatar_url: updated.avatar_url,
      },
    });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Update account error:', e);
    return NextResponse.json({ error: '更新资料失败' }, { status: 500 });
  }
}