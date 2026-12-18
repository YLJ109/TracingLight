import { courseCatalog } from '@/services/student-course-catalog';
import { studentCourseIds } from '@/lib/course-access';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { course, user, courseListing } from '@/storage/database/shared/schema';
import { eq, and, or, isNull, inArray } from 'drizzle-orm';

/** 学生端课程列表（本班级课程） */
export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth(request, 'student');
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const search=new URL(request.url).searchParams;
    if (search.get('view')==='catalog') {
      const id=search.has('course_id') ? Number(search.get('course_id')) : null;
      if (id!==null && (!Number.isSafeInteger(id)||id<=0)) return NextResponse.json({error:'课程编号无效'},{status:400});
      const now=Date.now();
      const data=courseCatalog(authUser.userId,id,now);
      if (id!==null && !data.length) return NextResponse.json({error:'该课程已不可用，请返回我的课程重新选择'},{status:403});
      return NextResponse.json({success:true,data,now},{headers:{'Cache-Control':'private, no-store'}});
    }
    const db = getDb();
    const stu = (await db.select({ class_id: user.class_id }).from(user)
      .where(eq(user.id, authUser.userId)).limit(1).execute())[0];
    if (!stu?.class_id) return NextResponse.json({ success: true, data: [] });
    const list = await db.select({ id: course.id, name: course.name }).from(course)
      .leftJoin(courseListing,eq(courseListing.course_id,course.id))
      .where(and(inArray(course.id,studentCourseIds(authUser.userId)),or(isNull(courseListing.state),eq(courseListing.state,'published')))).execute();
    return NextResponse.json({ success: true, data: list });
  } catch (e) {
    console.error('Student courses error:', e);
    return NextResponse.json({ error: '获取课程失败' }, { status: 500 });
  }
}
