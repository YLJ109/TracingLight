import { studentExams } from '@/services/student-coursework';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuthWithStatus } from '@/lib/server-auth';

/** 学生「我的考试」列表：展示本届学生的报考考试与状态 */
export async function GET(request: NextRequest) {
  const r = await requireAuthWithStatus(request, 'student');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const now=Date.now();
  return NextResponse.json({exams:studentExams(r.user.userId,now),now});
}
