import { NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { assignment, question, answer, knowledgePoint, user, gradingTask } from '@/storage/database/shared/schema';
import { eq, and, inArray } from 'drizzle-orm';
import type { ServerUser } from '@/lib/server-auth';
import { canGradeRoster } from '@/lib/teacher-scope';
import { gradeOneAndRecord, notifyGraded } from '@/services/grading.service';
import { aiErrorResponse } from '@/lib/ai/client';
import { gradingExecution } from '@/modules/jobs/execution';
import { writeAudit } from '@/lib/audit';

/**
 * 批量批改（教师端主链路）：
 * 对某学生在某作业下所有未批改的作答，逐题走统一批改管线
 * （空答 0 分 → 客观题规则引擎（含数学等价/多选半对）→ 主观题 AI 四维评分），
 * 与单题批改 /api/ai/grade 完全同源，保证同一答案任何入口得分一致。
 * 每题落库（批改记录/错题/掌握度）在独立事务内完成；单题 AI 失败不中断整体，返回 partial。
 */
export async function runBatchGrading(userAuth: ServerUser, input: { assignment_id: number; student_id: number }, forwardHeaders?: Headers) {
  try {
    const { assignment_id, student_id } = input;

    const db = getDb();

    // 跨租户隔离：作业属于当前教师且学生在授课范围
    if (!canGradeRoster(userAuth.userId, assignment_id, [student_id])) {
      return NextResponse.json({ error: '无权批改该作业或学生' }, { status: 403 });
    }

    // Get assignment
    const assignmentData = (await db.select().from(assignment)
      .where(eq(assignment.id, Number(assignment_id))).limit(1).execute())[0] || null;
    if (!assignmentData) {
      return NextResponse.json({ error: '作业不存在' }, { status: 404 });
    }

    // Get questions（含知识点名称，供 AI 提示词）
    const questionIds = (assignmentData.question_ids as number[]) || [];
    const questions = questionIds.length > 0
      ? await db.select().from(question).where(inArray(question.id, questionIds)).execute()
      : [];
    const questionMap = new Map(questions.map((q) => [q.id, q]));

    // 知识点名称批量
    const kpIds = [...new Set(questions.map((q) => q.knowledge_point_id).filter(Boolean))];
    const kpMap = new Map<number, string>();
    if (kpIds.length > 0) {
      (await db.select({ id: knowledgePoint.id, name: knowledgePoint.name })
        .from(knowledgePoint).where(inArray(knowledgePoint.id, kpIds as number[]))
        .execute())
        .forEach((kp) => kpMap.set(kp.id, kp.name));
    }

    // 学生层级（保留字段语义，供扩展）
    void (await db.select({ student_level: user.student_level }).from(user)
      .where(eq(user.id, Number(student_id))).limit(1).execute())[0];

    // Get student answers
    const answers = await db.select().from(answer).where(
      and(
        eq(answer.assignment_id, Number(assignment_id)),
        eq(answer.student_id, Number(student_id)),
        eq(answer.is_submitted, true),
        eq(answer.returned, false)
      )
    ).execute();

    if (!answers || answers.length === 0) {
      return NextResponse.json({ error: '学生未提交作业' }, { status: 400 });
    }

    // 逐题走统一管线
    const results: Array<Record<string, unknown>> = [];
    const failed: Array<{ question_id: number; error: string }> = [];

    for (const answerData of answers) {
      const qId = answerData.question_id;
      const q = questionMap.get(qId);
      if (!q) continue;
      // 前一题等待模型时，教师可能已单独批改并复核本题。逐题同步检查，
      // 本题发起请求后的并发修改再由 recordGrading 的事务版本校验拦截。
      const completed = db.select({ completedAt: gradingTask.completed_at, override: gradingTask.teacher_override_score })
        .from(gradingTask).where(and(
          eq(gradingTask.assignment_id, assignment_id),
          eq(gradingTask.student_id, student_id),
          eq(gradingTask.question_id, qId),
          eq(gradingTask.answer_id, answerData.id),
          eq(gradingTask.status, 'completed'),
        )).all();
      const submittedAt = answerData.submitted_at;
      if (completed.some(row => !submittedAt || (row.completedAt
        ? Date.parse(submittedAt) <= Date.parse(row.completedAt)
        : row.override !== null))) continue;

      try {
        const execution = gradingExecution.getStore();
        execution?.assertCurrent();
        const grade = () => gradeOneAndRecord({
          actor:userAuth,
          questionData: q,
          studentId: Number(student_id),
          assignmentId: Number(assignment_id),
          studentAnswer: answerData.student_answer || '',
          answerId: answerData.id,
          knowledgePointName: kpMap.get(q.knowledge_point_id) || '未知知识点',
          forwardHeaders,
          notify: false,
        });
        const { result, gradingTaskId } = await (execution
          ? gradingExecution.run({ ...execution, key: execution.key + ':' + qId }, grade)
          : grade());
        results.push({
          question_id: qId,
          total_score: result.total_score,
          full_score: result.full_score,
          grading_task_id: gradingTaskId,
          error_type: result.error_type || null,
        });
      } catch (err) {
        // 单题模型错误可以继续，任务失效则立即结束，避免发送过期的批改通知。
        gradingExecution.getStore()?.assertCurrent();
        console.error(`Batch grading failed for question ${qId}:`, err instanceof Error ? err.name : 'UnknownError');
        failed.push({ question_id: qId, error: '批改失败' });
      }
      // 批改纯规则题也要让出事件循环，避免一整份作业连续落盘阻塞其他同学提交。
      if (gradingExecution.getStore()) await new Promise<void>(resolve=>setImmediate(resolve));
    }

    // 成绩公布改为教师主导：批改完成仅落成绩，不自动公布；教师复核后在批改台手动「公布成绩」。
    // 不再有任何自动置 grades_published 的副作用（含纯客观题作业提交即出分的旧兜底）。

    // P1-1：批量批改完成后发一条汇总通知（避免逐题刷屏）
    if (results.length > 0) {
      gradingExecution.getStore()?.assertCurrent();
      notifyGraded(Number(student_id), Number(assignment_id));

      // AI 批量批改埋点（静默，失败不影响响应），批改成功后埋点一次
      try {
        writeAudit({
          operatorId: userAuth.userId,
          operatorName: userAuth.username,
          action: 'ai_batch_grade',
          targetType: 'assignment',
          targetId: Number(assignment_id),
          detail: `AI批改作业「${String(assignmentData.title).slice(0, 50)}」`,
        });
      } catch (auditErr) {
        console.error('AI batch grade audit error:', auditErr);
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        graded_count: results.length,
        failed_count: failed.length,
        results,
        failed,
      },
    });
  } catch (e) {
    if (e instanceof Response) return e;
    if (e instanceof Error && e.message === 'GRADING_INPUT_CHANGED') {
      return NextResponse.json({ error: '批改输入已变化，请重新提交批改' }, { status: 409 });
    }
    if (e instanceof Error && e.message === 'GRADING_LEASE_LOST') {
      return NextResponse.json({ error: '批改任务执行权已过期' }, { status: 409 });
    }
    console.error('Batch grading error:', e instanceof Error ? e.name : 'UnknownError');
    const cfgErr = aiErrorResponse(e);
    if (cfgErr) return cfgErr;
    return NextResponse.json({ error: '批量批改失败' }, { status: 500 });
  }
}
