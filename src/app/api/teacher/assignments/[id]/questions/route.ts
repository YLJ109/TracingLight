import { assignmentPhase } from '@/lib/assignment-stats';
import { rosterStats } from '@/services/assignment-roster';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { eq, inArray } from 'drizzle-orm';
import { hasPendingRelease } from '@/lib/visible-errors';
import { pendingGradeEdits } from '@/services/grade-review';
import { assignment, question, knowledgePoint, course } from '@/storage/database/shared/schema';


// GET /api/teacher/assignments/[id]/questions - 获取作业包含的题目详情+学生提交情况
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await requireAuth(request, 'teacher');
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();
    const { id } = await params;
    const assignmentId = parseInt(id);

    // 获取作业信息
    const asgnRows = await db.select().from(assignment)
      .where(eq(assignment.id, assignmentId))
      .limit(1).execute();
    const asgn = asgnRows[0] || null;

    if (!asgn) {
      return NextResponse.json({ error: '作业不存在' }, { status: 404 });
    }

    // 跨租户隔离：仅作业创建教师可访问（与作业列表 `assignment.teacher_id` 归口一致）
    if (asgn.teacher_id !== authUser.userId) {
      return NextResponse.json({ error: '无权访问该作业' }, { status: 403 });
    }


    // 获取关联的课程名称
    const courseRow = (await db.select({ id: assignment.course_id, name: course.name, classId: course.class_id })
      .from(assignment)
      .innerJoin(course, eq(assignment.course_id, course.id))
      .where(eq(assignment.id, assignmentId))
      .limit(1).execute())[0] || null;

    const assignmentWithCourse = {
      ...asgn,
      grades_published:!!asgn.grades_published && !hasPendingRelease(assignmentId) && !pendingGradeEdits(db,assignmentId).length,
      course: courseRow ? { name: courseRow.name } : null,
    };

    // 获取题目详情
    const questionIds: number[] = (asgn.question_ids as number[]) || [];
    let questions: (typeof question.$inferSelect)[] = [];
    if (questionIds.length > 0) {
      questions = await db.select().from(question)
        .where(inArray(question.id, questionIds))
        .execute();
    }

    // 为每道题附加知识点名称
    const kpIds = [...new Set(questions.map((q) => q.knowledge_point_id).filter(Boolean))];
    const kpMap = new Map<number, string>();
    if (kpIds.length > 0) {
      const kps = await db.select({ id: knowledgePoint.id, name: knowledgePoint.name })
        .from(knowledgePoint)
        .where(inArray(knowledgePoint.id, kpIds as number[]))
        .execute();
      kps.forEach((kp) => kpMap.set(kp.id, kp.name));
    }
    const byId = new Map(questions.map(q => [q.id, q]));
    const questionsWithKp = questionIds.map(id => byId.get(Number(id))).filter(q => q !== undefined).map((q) => ({
      ...q,
      knowledge_point: kpMap.has(q.knowledge_point_id)
        ? { name: kpMap.get(q.knowledge_point_id) }
        : null,
    }));

    const stats = await rosterStats(authUser.userId, asgn.course_id, assignmentId, questionIds);
    const submissions = stats.map(s => ({
      student_id: s.studentId, real_name: s.studentName, student_level: s.studentLevel,
      is_submitted: s.submittedCount > 0, total_score: s.status === 'completed' ? s.totalScore : null,
      graded_count: s.completedCount, total_questions: s.totalQuestions,
    }));

    const submitted = submissions.filter(s => s.is_submitted);
    const completed = submitted.filter(s => s.total_questions > 0 && s.graded_count === s.total_questions);
    const avgScore = completed.reduce((sum, s) => sum + (s.total_score ?? 0), 0) / (completed.length || 1);
    return NextResponse.json({
      success: true,
      data: {
        ...assignmentWithCourse,
        phase: assignmentPhase(asgn),
        questions: questionsWithKp,
        submissions,
        stats: {
          submitted_count: submitted.length,
          graded_count: completed.length,
          avg_score: Math.round(avgScore * 10) / 10,
        },
      },
    });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === "number") return e as NextResponse;
    console.error('Get assignment detail error:', e);
    return NextResponse.json({ error: '获取作业详情失败' }, { status: 500 });
  }
}
