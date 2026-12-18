import { singleGradeInput } from '@/lib/ai/contracts';
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/storage/database/db";
import { aiErrorResponse } from "@/lib/ai/client";
import { question, answer, assignment, knowledgePoint } from "@/storage/database/shared/schema";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "@/lib/server-auth";
import { canGradeRoster } from "@/lib/teacher-scope";
import { gradeOneAndRecord, maybeAutoPublishGrades } from "@/services/grading.service";

export async function POST(request: NextRequest) {
  try {
    const userAuth = await requireAuth(request, 'teacher');
    if (!userAuth) return NextResponse.json({ error: '未登录' }, { status: 401 });
    let body: unknown;
    try { body = await request.json(); } catch {
      return NextResponse.json({ error: '请求必须是合法JSON' }, { status: 400 });
    }
    const parsed = singleGradeInput.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: '批改参数必须为有效的正整数ID' }, { status: 400 });
    const { question_id, student_id, assignment_id } = parsed.data;

    const db = getDb();

    // 跨租户隔离：作业必须属于当前教师，且学生在其授课范围
    if (!canGradeRoster(userAuth.userId, assignment_id, [student_id])) {
      return NextResponse.json({ error: '无权批改该作业或学生' }, { status: 403 });
    }

    const assignmentData = (await db.select().from(assignment).where(eq(assignment.id, assignment_id)).limit(1).execute())[0];
    if (!Array.isArray(assignmentData?.question_ids) || !assignmentData.question_ids.includes(question_id)) {
      return NextResponse.json({ error: '题目不属于该作业' }, { status: 400 });
    }

    // 1. 获取题目信息
    const questionData = (await db.select().from(question).where(eq(question.id, Number(question_id))).limit(1).execute())[0] || null;
    if (!questionData) {
      return NextResponse.json({ error: "题目不存在" }, { status: 404 });
    }

    // 2. 知识点名称（供 AI 批改提示词）
    const kp = questionData.knowledge_point_id
      ? (await db.select({ name: knowledgePoint.name }).from(knowledgePoint).where(eq(knowledgePoint.id, questionData.knowledge_point_id)).limit(1).execute())[0]
      : null;

    // 3. 获取学生作答
    const answerData = (await db.select().from(answer).where(
      and(
        eq(answer.assignment_id, Number(assignment_id)),
        eq(answer.student_id, Number(student_id)),
        eq(answer.question_id, Number(question_id))
      )
    ).limit(1).execute())[0] || null;

    if (!answerData?.is_submitted || answerData.returned) {
      return NextResponse.json({ error: '学生尚未提交该题或已被退回重做' }, { status: 400 });
    }

    // 4. 统一批改管线：计分（空答/规则引擎/AI）+ 事务落库（批改记录/错题/掌握度）+ 即时落盘
    const { result, gradingTaskId } = await gradeOneAndRecord({
      actor:userAuth,
      questionData,
      studentId: Number(student_id),
      assignmentId: Number(assignment_id),
      studentAnswer: answerData?.student_answer || "",
      answerId: answerData?.id || 0,
      knowledgePointName: kp?.name || "未知知识点",
      forwardHeaders: request.headers,
      notify: true,
    });

    // 保留兼容入口；该函数不自动公布成绩，仍由教师复核后手动公布。
    maybeAutoPublishGrades(Number(assignment_id));

    return NextResponse.json({
      success: true,
      data: {
        grading_task_id: gradingTaskId,
        ...result,
      },
    });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("AI grading error:", error instanceof Error ? error.name : "UnknownError");
    const cfgErr = aiErrorResponse(error);
    if (cfgErr) return cfgErr;
    return NextResponse.json(
      { error: "AI批改失败，请稍后重试" },
      { status: 500 }
    );
  }
}
