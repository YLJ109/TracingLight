import { eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { aiErrorResponse } from '@/lib/ai/client';
import { requireAuth } from '@/lib/server-auth';
import { canGradeRoster } from '@/lib/teacher-scope';
import { getDb } from '@/storage/database/db';
import { assignment, gradingTask, knowledgePoint, question } from '@/storage/database/shared/schema';
import { currentReviewAnswer } from '@/services/grade-review';
import { computeGrade, getActiveGradingRules } from '@/services/grading.service';
import { gradingReviewRevision } from '@/services/grading-version';
import { isLabReportQuestion } from '@/lib/assignment-kind';

const conflict = () => NextResponse.json({ error: '答卷或评分已变化，请刷新后重试' }, { status: 409 });

export async function POST(request: NextRequest) {
  const teacher = await requireAuth(request, 'teacher');
  if (!teacher) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!Number.isSafeInteger(body?.grading_task_id) || body.grading_task_id < 1) {
    return NextResponse.json({ error: '批改记录无效' }, { status: 400 });
  }

  try {
    const db = getDb();
    const task = db.select().from(gradingTask).where(eq(gradingTask.id, body.grading_task_id)).get();
    if (!task) return NextResponse.json({ error: '批改记录不存在' }, { status: 404 });
    const work = db.select().from(assignment).where(eq(assignment.id, task.assignment_id)).get();
    if (!work || work.teacher_id !== teacher.userId || !canGradeRoster(teacher.userId, task.assignment_id, [task.student_id])) {
      return NextResponse.json({ error: '无权批改此答卷' }, { status: 403 });
    }
    const submitted=currentReviewAnswer(db,task);
    if (!submitted) return conflict();

    const report = db.select().from(question).where(eq(question.id, task.question_id)).get();
    if (!report || !isLabReportQuestion(report) || report.course_id !== work.course_id ||
        !(work.question_ids as number[]).includes(report.id)) {
      return NextResponse.json({ error: '此操作只适用于实验报告' }, { status: 400 });
    }

    const revision = gradingReviewRevision(db, work.id, task.student_id, report.id);
    const point = db.select({ name: knowledgePoint.name }).from(knowledgePoint).where(eq(knowledgePoint.id, report.knowledge_point_id)).get();
    const rules = await getActiveGradingRules(teacher.userId, work.course_id, report.question_type);
    const result = await computeGrade(report, submitted.student_answer ?? '', point?.name ?? '',
      request.headers, rules, task.full_score, { feature: 'grade', actor: teacher, courseId: work.course_id }, task.student_id);
    if (gradingReviewRevision(db, work.id, task.student_id, report.id) !== revision) return conflict();
    return NextResponse.json({ success: true, data: { score: result.total_score, comment: result.overall_comment, revision } },
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof Error && error.message === '实验报告无法提取正文，需教师查看原件后评分') {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    return aiErrorResponse(error) ?? NextResponse.json({ error: 'AI 重新批改失败，请稍后重试' }, { status: 500 });
  }
}
