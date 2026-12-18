import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq } from 'drizzle-orm';
import { exam, examAttempt, examGrading } from '@/storage/database/shared/schema';
import { writeAudit } from '@/lib/audit';

/** 手动公布成绩（发布模式=按时间/手动时触发） */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'teacher');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const id = parseInt((await params).id);
  const row = (await db.select().from(exam).where(eq(exam.id, id)).execute())[0];
  if (!row) return NextResponse.json({ error: '考试不存在' }, { status: 404 });
  if (row.teacher_id !== r.user.userId) return NextResponse.json({ error: '无权限' }, { status: 403 });

  if (row.grades_published) return NextResponse.json({ok:true,grades_published:true});
  const attempts=db.select().from(examAttempt).where(eq(examAttempt.exam_id,id)).all();
  if (row.status!=='closed'||!attempts.length||attempts.some(a=>!['submitted','auto_submitted','terminated'].includes(a.status??'')))
    return NextResponse.json({error:'请先结束考试并确认答卷已提交'},{status:409});
  const grades=db.select().from(examGrading).where(eq(examGrading.exam_id,id)).all();
  const graded=new Set(grades.filter(g=>g.status==='completed' && (g.teacher_override_score??g.total_score)!=null)
    .map(g=>g.student_id+'-'+g.question_id));
  if(attempts.some(a=>(row.question_ids as number[]).some(q=>!graded.has(a.student_id+'-'+q))))
    return NextResponse.json({error:'还有未批改的答卷，请完成复核后再公布'},{status:409});
  await db.update(exam).set({ grades_published: true, updated_at: new Date().toISOString() }).where(eq(exam.id, id)).execute();

  saveDb();
  // 考试公布成绩埋点（静默，失败不影响响应）
  writeAudit({
    operatorId: r.user.userId,
    operatorName: r.user.username,
    action: 'exam_grades_published',
    targetType: 'exam',
    targetId: id,
    detail: `公布考试「${row.title}」成绩`,
  });

  return NextResponse.json({ ok: true, grades_published: true });
}