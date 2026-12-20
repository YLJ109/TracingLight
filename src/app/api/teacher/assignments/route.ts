import { courseStudentIds, rosterSelections } from '@/lib/course-access';
import { assignmentPhase } from '@/lib/assignment-stats';
import { assignmentStats } from '@/lib/assignment-stats';
import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { eq, desc, and, inArray } from 'drizzle-orm';
import { assignment, user, gradingTask, answer, course, classInfo, question, notification } from '@/storage/database/shared/schema';
import { getTeacherCourseIds, getTeacherClassIds } from '@/lib/teacher-scope';
import { isObjectiveType } from '@/lib/objective-grading';
import { allocateScores } from '@/lib/score-allocator';
import { writeAudit } from '@/lib/audit';
import { pendingGradeAssignmentIds } from '@/services/grade-review';

/** 作业配置的每题分值总和（question_scores 以 {questionId: score} 存储，key 为字符串） */
function sumScores(qs: unknown): number {
  if (!qs || typeof qs !== 'object') return 0;
  return Object.values(qs as Record<string, number>).reduce((a, b) => a + (Number(b) || 0), 0);
}

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth(request, 'teacher');
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();
    const { searchParams } = new URL(request.url);
    const courseId = searchParams.get('course_id');
    const status = searchParams.get('status');
    const studentId = searchParams.get('student_id');
    const classId = searchParams.get('class_id');

    // Build assignment query with optional filters
    // 跨租户隔离：仅返回当前教师本人创建的作业
    const asgnFilters = [eq(assignment.teacher_id, authUser.userId)];
    if (courseId) asgnFilters.push(eq(assignment.course_id, parseInt(courseId)));
    if (status) asgnFilters.push(eq(assignment.status, status));

    const assignments = await db.select().from(assignment)
      .where(and(...asgnFilters))
      .orderBy(desc(assignment.created_at))
      .execute();
    const questionIds=[...new Set(assignments.flatMap(row=>row.question_ids as number[]))];
    const labIds=new Set(questionIds.length?db.select({id:question.id, question_type:question.question_type, source:question.source, options:question.options}).from(question)
      .where(and(inArray(question.id,questionIds),eq(question.question_type,'attachment'))).all().filter(isLabReportQuestion).map(row=>row.id):[]);

    // Get all students (filtered by class)
    // 跨租户隔离：仅当前教师授课班级下的学生
    const classIds = await getTeacherClassIds(authUser.userId);
    const studentFilters = [eq(user.role, 'student'), eq(user.is_active, true)];
    studentFilters.push(inArray(user.class_id, classIds));
    if (classId) studentFilters.push(eq(user.class_id, Number(classId)));
    const assignmentIds = assignments.map(row => row.id);
    const pendingRevisions=pendingGradeAssignmentIds(db,assignmentIds);

    const allStudents = await db.select({
      id: user.id,
      real_name: user.real_name,
      username: user.username,
      student_level: user.student_level,
      class_id: user.class_id,
    }).from(user).where(and(...studentFilters)).execute();

    // Get all grading records（仅 completed；退回/重批旧行 status=superseded 不计入）
    const allGradings = await db.select({
      id: gradingTask.id,
      answer_id: gradingTask.answer_id,
      assignment_id: gradingTask.assignment_id,
      student_id: gradingTask.student_id,
      question_id: gradingTask.question_id,
      total_score: gradingTask.total_score,
      full_score: gradingTask.full_score,
      teacher_override_score: gradingTask.teacher_override_score,
      completed_at: gradingTask.completed_at,
      status: gradingTask.status,
    }).from(gradingTask)
      .where(and(eq(gradingTask.status, 'completed'), inArray(gradingTask.assignment_id, assignmentIds)))
      .execute();

    // Get all answer records
    const allAnswers = await db.select({
      id: answer.id,
      assignment_id: answer.assignment_id,
      student_id: answer.student_id,
      question_id: answer.question_id,
      release_pending:answer.release_pending,
      returned: answer.returned,
      is_submitted: answer.is_submitted,
    }).from(answer).where(inArray(answer.assignment_id, assignmentIds)).execute();

    // Get course list（跨租户：取「授课课程 ∪ 本人创建的作业所覆盖课程」并集，
    // 保证课程筛选/新建选择能覆盖到作业实际归属的课程，避免课程显示不全）
    const myCourseIdsDrop = await getTeacherCourseIds(authUser.userId);
    const myAssignmentCourseIds = (await db.selectDistinct({ course_id: assignment.course_id })
      .from(assignment)
      .where(eq(assignment.teacher_id, authUser.userId))
      .execute())
      .map((r) => r.course_id)
      .filter((v): v is number => v != null);
    const unionCourseIds = [...new Set([...myCourseIdsDrop, ...myAssignmentCourseIds])];
    const courses = unionCourseIds.length > 0
      ? await db.select({
          id: course.id,
          name: course.name,
          class_id: course.class_id,
        }).from(course).where(inArray(course.id, unionCourseIds)).orderBy(course.id).execute()
      : [];

    // Get class list（跨租户：仅本人授课班级）
    const myClassIdsDrop = await getTeacherClassIds(authUser.userId);
    const classes = myClassIdsDrop.length > 0
      ? await db.select({
          id: classInfo.id,
          name: classInfo.name,
        }).from(classInfo).where(inArray(classInfo.id, myClassIdsDrop)).orderBy(classInfo.id).execute()
      : [];

    // Build enriched statistics for each assignment
    const selected = rosterSelections(courses.map(c=>c.id));
    const enrichedData = assignments.map((asgn) => {
      const selectedCourse = courses.find(c => c.id === asgn.course_id);
      const members = allStudents.filter(s => s.class_id === selectedCourse?.class_id && (selected.get(asgn.course_id)?.has(s.id) ?? true));
      const ids = (asgn.question_ids as number[]) || [];
      const totalQuestions = ids.length;
      const studentStats = assignmentStats(members, ids,
        allAnswers.filter(a => a.assignment_id === asgn.id),
        allGradings.filter(g => g.assignment_id === asgn.id));

      // Filter by student
      const filteredStudentStats = studentId
        ? studentStats.filter((s) => s.studentId === parseInt(studentId))
        : studentStats;

      const submittedCount = studentStats.filter(s => s.submittedCount > 0).length;
      const graded = studentStats.filter(s => s.status === 'completed');
      const gradedCount = graded.length;
      const avgScore = graded.length > 0
        ? Math.round((graded.reduce((sum, s) => sum + s.avgScore, 0) / graded.length) * 10) / 10
        : 0;
      // 满分 = 该作业配置的每题分值总和（normalize 后恒为 100）；缺失时兜底 100
      const fullScore = sumScores(asgn.question_scores) || asgn.total_score || 100;

      return {
        ...asgn,
        grades_published:!!asgn.grades_published && !pendingRevisions.has(asgn.id) &&
          !allAnswers.some(a=>a.assignment_id===asgn.id&&a.release_pending),
        phase: assignmentPhase(asgn),
        course: selectedCourse ?? null,
        full_score: fullScore,
        question_count: totalQuestions,
        is_lab_report: ids.some(id=>labIds.has(id)),
        submitted_count: submittedCount,
        graded_count: gradedCount,
        total_students: members.length,
        avg_score: avgScore,
        student_stats: filteredStudentStats,
      };
    });

    return NextResponse.json({
      success: true,
      data: enrichedData,
      courses,
      classes,
      students: allStudents,
    });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === "number") return e as NextResponse;
    console.error('Get assignments error:', e);
    return NextResponse.json({ error: '获取作业列表失败' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await requireAuth(request, 'teacher');
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();
    const body = await request.json();
    const questionIds: number[] = body.question_ids || [];

    if (!Array.isArray(questionIds) || !questionIds.length ||
        questionIds.some(id => !Number.isSafeInteger(id) || id <= 0) ||
        new Set(questionIds).size !== questionIds.length) {
      return NextResponse.json({ error: '请选择有效且不重复的题目' }, { status: 400 });
    }
    const allowedCourses = await getTeacherCourseIds(authUser.userId);
    // 判断是否含主观题（简答/编程）+ 取题目用于自动分配分值
    let hasSubjective = false;
    let questionScores: Record<number, number> | undefined = undefined;
    if (questionIds.length > 0) {
      const qRows = await db.select({
        id: question.id,
        question_type: question.question_type,
        difficulty: question.difficulty,
      })
        .from(question)
        .where(and(inArray(question.id, questionIds), inArray(question.course_id, allowedCourses)))
        .execute();
      if (qRows.length !== questionIds.length) return NextResponse.json({ error: '题目不存在或不可用' }, { status: 400 });
      hasSubjective = qRows.some(q => !isObjectiveType(q.question_type));
      // 每题分值：前端可按难度/题型微调传入 question_scores；未传则服务端自动分配（合计=100）
      if (body.question_scores && typeof body.question_scores === 'object') {
        questionScores = body.question_scores;
      } else if (qRows.length > 0) {
        questionScores = allocateScores(qRows.map(q => ({
          id: q.id, question_type: q.question_type, difficulty: q.difficulty,
        }))).scores;
      }
    }
    // 批改方式：教师显式指定 auto/teacher_review，否则按是否含主观题默认
    const reviewMode = (body.review_mode && body.review_mode !== 'auto_judge')
      ? body.review_mode
      : (hasSubjective ? 'teacher_review' : 'auto');

    // 校验课程归属，防止往其他教师的课程发布作业（跨租户）
    const teacherCourseIds = await getTeacherCourseIds(authUser.userId);
    if (!body.course_id || !teacherCourseIds.includes(Number(body.course_id))) {
      return NextResponse.json({ error: '课程不存在或不在您的授课范围内' }, { status: 403 });
    }

    const result = await db.insert(assignment).values({
      course_id: body.course_id,
      // 归属强制取自 token，杜绝伪造 teacher_id（IDOR）
      teacher_id: authUser.userId,
      title: body.title,
      description: body.description || '',
      question_ids: questionIds,
      total_score: body.total_score,
      start_time: body.start_time,
      end_time: body.end_time,
      status: body.status || 'published',
      review_mode: reviewMode,
      has_subjective: hasSubjective,
      question_scores: questionScores,
      // 生生互评配置：仅接受白名单字段
      peer_review: body.peer_review && typeof body.peer_review === 'object'
        ? {
            enabled: !!body.peer_review.enabled,
            count: Math.min(10, Math.max(1, Math.round(Number(body.peer_review.count) || 2))),
            reveal_name: !!(body.peer_review as { reveal_name?: boolean }).reveal_name,
          }
        : undefined,
      // 防作弊监督配置：仅接受白名单字段，杜绝任意字段注入
      monitor_config: body.monitor_config && typeof body.monitor_config === 'object'
        ? {
            disable_copy: !!body.monitor_config.disable_copy,
            disable_paste: !!body.monitor_config.disable_paste,
            enable_fullscreen: !!body.monitor_config.enable_fullscreen,
            disable_devtools: !!body.monitor_config.disable_devtools,
            min_time_seconds: Math.max(0, Number(body.monitor_config.min_time_seconds) || 0),
            max_blur_count: Math.max(0, Number(body.monitor_config.max_blur_count) || 5),
            similarity_threshold: Math.min(1, Math.max(0, Number(body.monitor_config.similarity_threshold) || 0.8)),
          }
        : undefined,
    }).returning().execute();

    const data = result[0];

    // 发布作业时，通知该课程班级的学生
    if (body.status !== 'draft') {
      const courseRow = (await db.select({ class_id: course.class_id, name: course.name })
        .from(course).where(eq(course.id, body.course_id)).execute())[0];
      if (courseRow?.class_id) {
        const students = await db.select({ id: user.id })
          .from(user)
          .where(and(eq(user.role, 'student'), inArray(user.id,courseStudentIds(Number(body.course_id))), eq(user.is_active, true)))
          .execute();
        for (const s of students) {
          await db.insert(notification).values({
            user_id: s.id,
            type: 'assignment',
            title: '新作业发布',
            content: `老师在《${courseRow.name}》发布了作业「${body.title}」`,
            link: '/student/assignments',
          }).execute();
        }
      }
    }

    saveDb();

    // 教师发布作业埋点（静默，失败不影响响应）
    writeAudit({
      operatorId: authUser.userId,
      operatorName: authUser.username,
      action: 'assignment_create',
      targetType: 'assignment',
      targetId: data?.id,
      detail: `发布作业「${body.title}」（${reviewMode === 'teacher_review' ? '教师批改' : '自动批改'}）`,
    });

    return NextResponse.json({ success: true, data });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === "number") return e as NextResponse;
    console.error('Create assignment error:', e);
    return NextResponse.json({ error: '创建作业失败' }, { status: 500 });
  }
}
import { isLabReportQuestion } from '@/lib/assignment-kind';
