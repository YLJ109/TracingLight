import { NextRequest, NextResponse } from 'next/server';
import { finalizeExamSubmission } from '@/lib/exam-submit';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq } from 'drizzle-orm';
import { DraftError, publishExam } from '@/services/exam-drafts';
import { examAttempt, exam } from '@/storage/database/shared/schema';

/** 发布/激活/关闭考试（draft→scheduled/active，或手动 active/closed） */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'teacher');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const id = parseInt((await params).id);
  const row = (await db.select().from(exam).where(eq(exam.id, id)).execute())[0];
  if (!row) return NextResponse.json({ error: '考试不存在' }, { status: 404 });
  if (row.teacher_id !== r.user.userId) return NextResponse.json({ error: '无权限' }, { status: 403 });

  const body = await request.json().catch(() => null);
  const action = body?.action; // publish / activate / close

  if (action === 'publish') {
    try {
      return NextResponse.json({status:publishExam(r.user.userId,id)});
    } catch (error) {
      if(error instanceof DraftError)return NextResponse.json({error:error.message},{status:error.status});
      return NextResponse.json({error:'发布未确认，请刷新后核对考试状态'}, {status:500});
    }
  }
  if (action!=='close' || !['scheduled','active','closed'].includes(row.status??''))
    return NextResponse.json({error:'当前状态无法执行该操作'},{status:409});
  const status='closed';

  db.update(exam).set({status,updated_at:new Date().toISOString()}).where(eq(exam.id,id)).run();
  saveDb();
  if (action==='close') {
    const attempts=db.select().from(examAttempt).where(eq(examAttempt.exam_id,id)).all();
    for(const attempt of attempts.filter(a=>a.status==='in_progress')) {
      const result=await finalizeExamSubmission(attempt.id,'terminate',[]);
      saveDb();
      if(!result.submitted)return NextResponse.json({error:'已停止入场，部分答卷未提交，请重试结束操作'},{status:409});
    }
  }

  return NextResponse.json({ status });
}
