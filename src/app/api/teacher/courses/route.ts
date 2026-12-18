import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { course, courseListing } from '@/storage/database/shared/schema';
import { requireAuth } from '@/lib/server-auth';
import { eq, and, or, isNull, getTableColumns } from 'drizzle-orm';
import { teacherDirectory } from './directory';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request, 'teacher');
    if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
    if(request.nextUrl.searchParams.get('view')==='directory') {
      return NextResponse.json({success:true,data:teacherDirectory(user.userId)},{headers:{'Cache-Control':'private, no-store'}});
    }

    const db = getDb();
    // 仅返回当前教师所授课程，杜绝越权查看他人课程
    const courses = await db.select(getTableColumns(course)).from(course).leftJoin(courseListing,eq(courseListing.course_id,course.id))
      .where(and(eq(course.teacher_id,user.userId),or(isNull(courseListing.state),eq(courseListing.state,'published')))).execute();

    return NextResponse.json({ success: true, data: courses });
  } catch (e) {
    console.error('Get courses error:', e);
    return NextResponse.json({ error: '获取课程列表失败' }, { status: 500 });
  }
}
