import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { scheduleRows } from '@/services/course-timetable';

export async function GET(request:NextRequest) {
  const student=await requireAuth(request,'student');
  if(!student) return NextResponse.json({error:'请先登录'},{status:401});
  return NextResponse.json({name:'我的课程表',editable:false,rows:scheduleRows(student.userId)},
    {headers:{'Cache-Control':'private, no-store'}});
}
