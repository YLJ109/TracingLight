import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { batchGradeInput } from '@/lib/ai/contracts';
import { runBatchGrading } from '@/services/batch-grading.service';

export async function POST(request: NextRequest) {
  const teacher = await requireAuth(request, 'teacher');
  if (!teacher) return NextResponse.json({ error: '未登录' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: '请求必须是合法JSON' }, { status: 400 });
  }
  const input = batchGradeInput.safeParse(body);
  if (!input.success) return NextResponse.json({ error: '批改参数必须为有效的正整数ID' }, { status: 400 });
  return runBatchGrading(teacher, input.data, request.headers);
}
