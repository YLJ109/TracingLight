import { studentResult } from '@/lib/student-assignment';
import { canAccessCourse } from '@/lib/course-access';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { assignment, question, answer, gradingTask, course } from '@/storage/database/shared/schema';
import { eq, and, inArray } from 'drizzle-orm';
import { isArchivedCoursework } from '@/lib/assignment-kind';
import { readArchivedCoursework } from '@/services/archived-coursework';

// GET /api/student/assignments/[id] - 获取学生作业详情（含题目和作答）
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(request, 'student');
    if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();
    const { id } = await params;
    const assignmentId = parseInt(id);

    // 数据归属强制绑定当前登录用户，杜绝越权（IDOR）
    const sid = user.userId;

    // 获取作业信息
    const assignmentRows = await db.select()
      .from(assignment)
      .where(eq(assignment.id, assignmentId))
      .limit(1)
      .execute();
    const assignmentData = assignmentRows[0] || null;

    if (!assignmentData || assignmentData.status === 'draft' || !await canAccessCourse(user, assignmentData.course_id)) {
      return NextResponse.json({ error: '作业不存在' }, { status: 404 });
    }

    // 获取关联课程
    const courseRows = await db.select()
      .from(course)
      .where(eq(course.id, assignmentData.course_id))
      .limit(1)
      .execute();
    const courseData = courseRows[0] || null;

    // 获取题目详情
    const questionIds: number[] = assignmentData.question_ids as number[] || [];
    let questions: (typeof question.$inferSelect)[] = [];
    if (questionIds.length > 0) {
      const fetched = await db.select()
        .from(question)
        .where(inArray(question.id, questionIds))
        .execute();
      // 按 assignment.question_ids 的原始顺序返回，避免 .orderBy(id) 打乱教师题序
      const qMap = new Map(fetched.map((q) => [q.id, q]));
      questions = questionIds.map((qid) => qMap.get(Number(qid))).filter(q => q !== undefined);
    }

    // 获取学生作答
    const studentAnswers = await db.select()
      .from(answer)
      .where(and(
        eq(answer.assignment_id, assignmentId),
        eq(answer.student_id, sid)
      ))
      .execute();

    // 获取批改结果
    const gradingTasks = await db.select()
      .from(gradingTask)
      .where(and(
        eq(gradingTask.assignment_id, assignmentId),
        eq(gradingTask.student_id, sid)
      ))
      .execute();

    // 构建题目+作答+批改的合并数据
    const answerMap = new Map(studentAnswers.map((a) => [a.question_id, a]));
    const result = studentResult(questionIds, studentAnswers, gradingTasks);
    const gradingMap = result.latest;
    const gradesPublished = !!assignmentData.grades_published && result.complete && !studentAnswers.some(a=>a.release_pending);
    function publishedGrade(questionId:number) {
      const grade=gradesPublished ? gradingMap.get(questionId) : undefined;
      if (!grade) return null;
      const revised=grade.teacher_override_score!=null && grade.teacher_override_score!==grade.total_score;
      return {
        total_score:grade.teacher_override_score??grade.total_score,
        ai_score:grade.total_score,
        full_score:grade.full_score,
        dimension_scores:revised?null:grade.dimension_scores,
        annotations:revised?[]:grade.annotations,
        teacher_comment:grade.teacher_override_comment,
        status:grade.status,
      };
    }

    const archived = questions.length===1 && isArchivedCoursework(questions[0]);
    const questionsWithAnswers = questions.map((q) => ({
      // 合并发布门控：成绩未发布时向学生隐藏参考答案(answer)与解析(analysis)，避免泄露
      ...(gradesPublished ? q : { ...q, answer: null, analysis: null }),
      student_answer: archived && !gradesPublished ? null : answerMap.get(q.id)?.student_answer || null,
      is_submitted: answerMap.get(q.id)?.is_submitted || false,
      submitted_at: answerMap.get(q.id)?.submitted_at || null,
      grading: publishedGrade(q.id),
    }));

    const returnComment = studentAnswers.find((a) => a.returned)?.return_comment || null;
    const original = archived ? answerMap.get(questions[0].id)?.student_answer ?? null : null;
    const archive = archived && result.submitted ? {
      original: gradesPublished ? original : null,
      questions: gradesPublished ? await readArchivedCoursework(original,sid) : [],
    } : null;

    return NextResponse.json({
      success: true,
      data: {
        ...assignmentData,
        student_id: sid,
        course: courseData ? { name: courseData.name } : null,
        questions: questionsWithAnswers,
        archive,
        my_score: gradesPublished ? result.score : null,
        grades_published: gradesPublished,
        is_submitted: result.submitted,
        returned: result.returned,
        return_comment: returnComment,
        answers: studentAnswers.map((a) => ({
          question_id: a.question_id,
          student_answer: archived && !gradesPublished ? null : a.student_answer,
          is_submitted: a.is_submitted,
          returned: a.returned,
          grading: publishedGrade(a.question_id),
        })),
      },
    });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === "number") return e as NextResponse;
    console.error('Get student assignment detail error:', e);
    return NextResponse.json({ error: '获取作业详情失败' }, { status: 500 });
  }
}
