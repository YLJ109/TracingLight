import { selectedCourseMember } from '@/lib/course-access';
import { teachingInbox } from '@/services/teaching-inbox';
import { assignmentTrend } from '@/services/assignment-trend';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { eq, and, inArray, desc } from 'drizzle-orm';
import { getTeacherCourseIds, getTeacherClassIds } from '@/lib/teacher-scope';
import {
  user,
  gradingTask, answer,
  knowledgeMasteryLog,
  errorBook,
  knowledgePoint,
  assignment,
  course,
  classInfo,
  learningBehaviorLog, learningMaterial,
} from '@/storage/database/shared/schema';

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth(request, 'teacher');
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();

    // ============ 教师数据范围（跨租户隔离） ============
    // 该教师只允许访问自己授课的课程/班级/学生，其他教师数据一律不可见
    const myCourseIds = await getTeacherCourseIds(authUser.userId);
    const myClassIds = await getTeacherClassIds(authUser.userId);

    // ============ 筛选参数 ============
    const sp = request.nextUrl.searchParams;
    const courseId = sp.get('course_id') ? Number(sp.get('course_id')) : null;
    const classId = sp.get('class_id') ? Number(sp.get('class_id')) : null;

    // 校验：courseId/classId 必须在教师本人范围内，否则拒绝访问
    if (courseId != null && !myCourseIds.includes(courseId)) {
      return NextResponse.json({ error: '无权访问该课程' }, { status: 403 });
    }
    if (classId != null && !myClassIds.includes(classId)) {
      return NextResponse.json({ error: '无权访问该班级' }, { status: 403 });
    }

    // 筛选选项：仅本人授课课程 / 本人授课班级
    const courses = myCourseIds.length > 0
      ? await db.select({ id: course.id, name: course.name, class_id: course.class_id })
          .from(course).where(inArray(course.id, myCourseIds)).execute()
      : [];
    const classes = myClassIds.length > 0
      ? await db.select({ id: classInfo.id, name: classInfo.name, grade: classInfo.grade })
          .from(classInfo).where(inArray(classInfo.id, myClassIds)).execute()
      : [];

    // ============ 学生集合过滤 ============
    const selectedCourses = courses.filter(c => (courseId == null || c.id === courseId) &&
      (classId == null || c.class_id === classId)).map(c => c.id);
    const members = db.select({
      id:user.id, real_name:user.real_name, student_level:user.student_level,
      class_id:user.class_id, courseId:course.id,
    }).from(user).innerJoin(course, eq(user.class_id, course.class_id)).where(and(
      eq(user.role, 'student'), eq(user.is_active, true), inArray(course.id, selectedCourses), selectedCourseMember(),
    )).all();
    // 总人数按学生去重。成绩、作答和行为仍须逐门核对，避免另一门课的选课关系保留退选记录。
    const rosters = new Map(selectedCourses.map(id => [id, new Set<number>()]));
    for (const member of members) rosters.get(member.courseId)?.add(member.id);
    const students = [...new Map(members.map(m => [m.id, m])).values()];
    const selectedStudents=students.map(s=>s.id);
    const assignments=await db.select({
      id:assignment.id,title:assignment.title,course_id:assignment.course_id,end_time:assignment.end_time,
      question_ids:assignment.question_ids,
      grades_published:assignment.grades_published,review_mode:assignment.review_mode,
    }).from(assignment).where(and(
      eq(assignment.teacher_id, authUser.userId), inArray(assignment.course_id, selectedCourses),
      inArray(assignment.status, ['published','closed'])
    )).orderBy(assignment.end_time).execute();
    const allKps=await db.select({
      id:knowledgePoint.id,name:knowledgePoint.name,course_id:knowledgePoint.course_id,
    }).from(knowledgePoint).where(inArray(knowledgePoint.course_id,selectedCourses)).execute();
    const selectedPoints=allKps.map(k=>k.id);

    const workRosters = new Map(assignments.map(a => [a.id, rosters.get(a.course_id)]));
    const pointRosters = new Map(allKps.map(k => [k.id, rosters.get(k.course_id)]));
    const inWork = (row:{assignment_id:number;student_id:number}) =>
      workRosters.get(row.assignment_id)?.has(row.student_id);
    const inPoint = (row:{knowledge_point_id:number;student_id:number}) =>
      pointRosters.get(row.knowledge_point_id)?.has(row.student_id);

    const completed=await db.select({
      answerId:gradingTask.answer_id,
      id: gradingTask.id,
      student_id: gradingTask.student_id,
      total_score: gradingTask.total_score,
      full_score: gradingTask.full_score,
      status: gradingTask.status,
      dimension_scores: gradingTask.dimension_scores,
      assignment_id: gradingTask.assignment_id,
      question_id: gradingTask.question_id,
      completed_at: gradingTask.completed_at,
      override:gradingTask.teacher_override_score,
     }).from(gradingTask).innerJoin(answer,eq(answer.id,gradingTask.answer_id)).where(and(
      eq(answer.is_submitted,true),eq(answer.returned,false),
      eq(gradingTask.status,'completed'),
      inArray(gradingTask.assignment_id,assignments.map(a=>a.id)),
      inArray(gradingTask.student_id,selectedStudents),
    )).orderBy(desc(gradingTask.completed_at),desc(gradingTask.id)).execute().then(rows => rows.filter(inWork));
    const submissions = await db.select({
      id:answer.id, assignment_id:answer.assignment_id, student_id:answer.student_id,
      question_id:answer.question_id, is_submitted:answer.is_submitted, release_pending:answer.release_pending,returned:answer.returned,
    }).from(answer).where(and(
      inArray(answer.assignment_id, assignments.map(a => a.id)), inArray(answer.student_id, selectedStudents),
      eq(answer.is_submitted, true)
    )).execute().then(rows => rows.filter(inWork));
    const inbox = teachingInbox(assignments, courses, students, submissions, completed.map(g => ({
      ...g, answer_id:g.answerId, teacher_override_score:g.override,
    })), rosters);
    const seen=new Set<number>();
    const gradings=completed.flatMap(g=>{
      if(seen.has(g.answerId))return [];
      seen.add(g.answerId);
      const total_score=g.override??g.total_score;
      return total_score==null || g.full_score<=0?[]:[{...g,total_score}];
    });
    const scoreRate=(rows:typeof gradings)=>{
      const total=rows.reduce((sum,g)=>sum+g.total_score,0);
      const full=rows.reduce((sum,g)=>sum+g.full_score,0);
      return full?Math.round(total/full*1000)/10:null;
    };

    const masteryData = await db.select({
      student_id: knowledgeMasteryLog.student_id,
      knowledge_point_id: knowledgeMasteryLog.knowledge_point_id,
      mastery_rate: knowledgeMasteryLog.mastery_rate,
    }).from(knowledgeMasteryLog)
      .where(and(inArray(knowledgeMasteryLog.student_id,selectedStudents),
        inArray(knowledgeMasteryLog.knowledge_point_id,selectedPoints))).execute().then(rows => rows.filter(inPoint));

    const errors = await db.select({
      student_id: errorBook.student_id,
      review_status: errorBook.review_status,
      knowledge_point_id: errorBook.knowledge_point_id,
      error_type: errorBook.error_type,
    }).from(errorBook)
      .where(and(inArray(errorBook.student_id,selectedStudents),
        inArray(errorBook.knowledge_point_id,selectedPoints))).execute().then(rows => rows.filter(inPoint));

    // 4.1 学习行为（阅读时长）：按学生聚合累计观看秒数 / 完成材料数 / 学习材料数
    const behaviorRows = await db.select({
      student_id: learningBehaviorLog.student_id,
      course_id: learningMaterial.course_id,
      watch_seconds: learningBehaviorLog.watch_duration,
      is_completed: learningBehaviorLog.is_completed,
    }).from(learningBehaviorLog)
      .innerJoin(learningMaterial,eq(learningMaterial.id,learningBehaviorLog.material_id))
      .where(and(inArray(learningBehaviorLog.student_id,selectedStudents),
        inArray(learningMaterial.course_id,selectedCourses))).execute();
    const behaviorMap = new Map<number, { readonlySeconds: number; completedMaterials: number; totalMaterials: number }>();
    behaviorRows.forEach((b) => {
      if (!rosters.get(b.course_id)?.has(b.student_id)) return;
      const cur = behaviorMap.get(b.student_id) || { readonlySeconds: 0, completedMaterials: 0, totalMaterials: 0 };
      cur.readonlySeconds += b.watch_seconds || 0;
      if (b.is_completed) cur.completedMaterials += 1;
      cur.totalMaterials += 1;
      behaviorMap.set(b.student_id, cur);
    });


    const classMap = new Map(classes.map((c) => [c.id, c.name]));
    const submittedByWork = new Map<number, Set<number>>();
    for (const row of submissions) {
      if (row.returned) continue;
      const ids = submittedByWork.get(row.assignment_id) ?? new Set<number>();
      ids.add(row.student_id);
      submittedByWork.set(row.assignment_id, ids);
    }
    const analytics = students.map((student) => {
      const studentGradings = gradings.filter((g) => g.student_id === student.id);
      const avgScore=scoreRate(studentGradings)??0;

      const completionDenom = assignments.filter(a => workRosters.get(a.id)?.has(student.id)).length;
      const distinctAssignments = assignments.filter(a => submittedByWork.get(a.id)?.has(student.id)).length;

      // Calculate 6 dimensions from actual grading data
      let knowledgeAccuracy = 0, logicCompleteness = 0, expressionClarity = 0, expansionAbility = 0;
      let dimensionCount = 0;

      studentGradings.forEach((g) => {
        if (g.dimension_scores) {
          const ds = (typeof g.dimension_scores === 'string'
            ? JSON.parse(g.dimension_scores as string)
            : g.dimension_scores) as Record<string, number>;
          if (typeof ds.knowledge_accuracy === 'number') { knowledgeAccuracy += ds.knowledge_accuracy; dimensionCount++; }
          if (typeof ds.logic_completeness === 'number') logicCompleteness += ds.logic_completeness;
          if (typeof ds.expression_clarity === 'number') expressionClarity += ds.expression_clarity;
          if (typeof ds.expansion === 'number') expansionAbility += ds.expansion;
        }
      });

      // 当前评分服务写入百分制，旧演示库的十分制维度缺少版本字段。
      knowledgeAccuracy = Math.round(Math.min(100, (knowledgeAccuracy / Math.max(dimensionCount, 1))));
      logicCompleteness = Math.round(Math.min(100, (logicCompleteness / Math.max(dimensionCount, 1))));
      expressionClarity = Math.round(Math.min(100, (expressionClarity / Math.max(dimensionCount, 1))));
      expansionAbility = Math.round(Math.min(100, (expansionAbility / Math.max(dimensionCount, 1))));

      const completionRate = completionDenom > 0 ? Math.min(100, (distinctAssignments / completionDenom) * 100) : 0;

      const studentErrors = errors.filter((e) => e.student_id === student.id);
      const resolvedErrors = studentErrors.filter((e) => e.review_status === 'mastered').length;
      const errorResolutionRate = studentErrors.length > 0 ? Math.round((resolvedErrors / studentErrors.length) * 100) : 0;

      const behavior = behaviorMap.get(student.id) || { readonlySeconds: 0, completedMaterials: 0, totalMaterials: 0 };

      return {
        id: student.id,
        name: student.real_name,
        level: student.student_level,
        class_id: student.class_id,
        class_name: student.class_id != null ? (classMap.get(student.class_id) || '') : '',
        avgScore,
        completedAssignments: distinctAssignments,
        totalGradings: studentGradings.length,
        totalErrors: studentErrors.length,
        resolvedErrors,
        readonlySeconds: behavior.readonlySeconds,
        readonlyMinutes: Math.round(behavior.readonlySeconds / 60),
        completedMaterials: behavior.completedMaterials,
        totalMaterials: behavior.totalMaterials,
        radarData: {
          knowledgeAccuracy,
          logicCompleteness,
          expressionClarity,
          expansionAbility,
          completionRate: Math.round(completionRate),
          errorResolutionRate,
        },
      };
    });

    // ============ Class Stats ============
    const avgClassScore=scoreRate(gradings);

    const levelDistribution = {
      top: analytics.filter((s) => s.level === 'top').length,
      medium: analytics.filter((s) => s.level === 'medium').length,
      weak: analytics.filter((s) => s.level === 'weak').length,
    };

    // ============ Knowledge Point Heatmap ============
    const kpMap = new Map<number, string>();
    allKps.forEach((kp) => kpMap.set(kp.id, kp.name));

    const knowledgePoints = [...new Set(masteryData
      .map((m) => kpMap.get(m.knowledge_point_id) || '')
      .filter(Boolean))];

    const heatmapData = masteryData.map((m) => ({
      studentId: m.student_id,
      studentName: students.find((s) => s.id === m.student_id)?.real_name || '',
      kpName: kpMap.get(m.knowledge_point_id) || '',
      kpId: m.knowledge_point_id,
      mastery: Math.round(m.mastery_rate || 0),
    })).filter((item) => item.kpName);

    // ============ Dynamic Trend Data ============
    const sortedAssignments=assignments;

    const trendData = assignmentTrend(analytics, gradings, sortedAssignments);

    // ============ Error Analysis Summary ============
    const errorSummary = {
      totalErrors: errors.length,
      masteredCount: errors.filter((e) => e.review_status === 'mastered').length,
      pendingCount: errors.filter((e) => e.review_status === 'pending').length,
      byLevel: {
        top: errors.filter((e) => {
          const s = analytics.find((a) => a.id === e.student_id);
          return s?.level === 'top';
        }).length,
        medium: errors.filter((e) => {
          const s = analytics.find((a) => a.id === e.student_id);
          return s?.level === 'medium';
        }).length,
        weak: errors.filter((e) => {
          const s = analytics.find((a) => a.id === e.student_id);
          return s?.level === 'weak';
        }).length,
      },
    };

    // ============ Assignment Completion Overview ============
    const assignmentCompletion = sortedAssignments.map((a) => {
      const aGradings = gradings.filter((g) => g.assignment_id === a.id);
      const submittedStudents = submittedByWork.get(a.id)?.size ?? 0;
      const avgScore=scoreRate(aGradings);
      return {
        id: a.id,
        title: a.title,
        endTime: a.end_time,
        submittedCount: submittedStudents,
        totalStudents: workRosters.get(a.id)?.size ?? 0,
        avgScore,
      };
    });

    // ============ 班级级概览指标（升级：更细颗粒度） ============
    const masteredErrors = errors.filter((e) => e.review_status === 'mastered').length;
    const overallAvg=avgClassScore;
    const participationRate = analytics.length > 0
      ? Math.round(analytics.filter((s) => s.completedAssignments > 0).length / analytics.length * 100)
      : 0;
    const errorResolutionRate = errors.length > 0 ? Math.round((masteredErrors / errors.length) * 100) : 0;
    const avgMasteryRate = masteryData.length > 0
      ? Math.round(masteryData.reduce((s, m) => s + (m.mastery_rate || 0), 0) / masteryData.length)
      : 0;
    const overview = {
      totalStudents: analytics.length,
      avgScore: overallAvg,                       // 平均得分（相对满分百分比）
      participationRate,                          // 作业参与率
      errorResolutionRate,                        // 错题解决率
      avgMasteryRate:masteryData.length?avgMasteryRate:null,                             // 平均知识掌握度
      totalErrors: errors.length,
      masteredErrors,
      pendingErrors: errors.length - masteredErrors,
    };

    // ============ 薄弱 / 优势知识点（按平均掌握度） ============
    const kpMasteryAcc: Record<number, { sum: number; count: number }> = {};
    masteryData.forEach((m) => {
      if (!kpMasteryAcc[m.knowledge_point_id]) kpMasteryAcc[m.knowledge_point_id] = { sum: 0, count: 0 };
      kpMasteryAcc[m.knowledge_point_id].sum += m.mastery_rate || 0;
      kpMasteryAcc[m.knowledge_point_id].count += 1;
    });
    const kpGapArr = Object.entries(kpMasteryAcc).map(([id, v]) => ({
      kpId: Number(id),
      kpName: kpMap.get(Number(id)) || '',
      avgMastery: Math.round(v.sum / Math.max(v.count, 1)),
    })).filter((x) => x.kpName);
    const weakKnowledgePoints = [...kpGapArr].sort((a, b) => a.avgMastery - b.avgMastery).slice(0, 5);
    const strongKnowledgePoints = [...kpGapArr].sort((a, b) => b.avgMastery - a.avgMastery).slice(0, 5);

    // ============ 错因分布（按 error_type） ============
    const errorTypeAcc: Record<string, number> = {};
    errors.forEach((e) => {
      if (e.error_type) errorTypeAcc[e.error_type] = (errorTypeAcc[e.error_type] || 0) + 1;
    });
    const errorTypeDistribution = Object.entries(errorTypeAcc)
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count);

    // ============ 分班级横向对比表 ============
    const classBreakdown = classes.map((c) => {
      const list = analytics.filter((s) => s.class_id === c.id);
      if (list.length === 0) return null;
      const ids=new Set(list.map(s=>s.id));
      const avgScore=scoreRate(gradings.filter(g=>ids.has(g.student_id)));
      const submittedCount = list.filter((s) => s.completedAssignments > 0).length;
      const errs = list.reduce((s, x) => s + x.totalErrors, 0);
      const mastered = list.reduce((s, x) => s + x.resolvedErrors, 0);
      return {
        classId: c.id,
        className: c.name,
        grade: c.grade,
        totalStudents: list.length,
        avgScore,
        participationRate: Math.round(submittedCount / list.length * 100),
        totalErrors: errs,
        errorResolutionRate: errs > 0 ? Math.round(mastered / errs * 100) : 0,
      };
    }).filter((x): x is NonNullable<typeof x> => x != null);

    return NextResponse.json({
      success: true,
      data: {
        inbox,
        students: analytics,
        classAvg: avgClassScore,
        totalStudents: analytics.length,
        levelDistribution,
        heatmapData,
        knowledgePoints,
        trendData,
        errorSummary,
        assignmentCompletion,
        overview,
        weakKnowledgePoints,
        strongKnowledgePoints,
        errorTypeDistribution,
        classBreakdown,
        // 阅读时长概览（按学生维度聚合，班级级统计在前端汇总）
        readingStats: {
          anytimeCount: analytics.filter((s) => s.readonlySeconds > 0).length,
          totalReadonlySeconds: analytics.reduce((sum, s) => sum + s.readonlySeconds, 0),
          completedMaterials: analytics.reduce((sum, s) => sum + s.completedMaterials, 0),
          totalMaterials: analytics.reduce((sum, s) => sum + s.totalMaterials, 0),
        },
        // 筛选选项
        courses,
        classes,
        selectedCourseId: courseId,
        selectedClassId: classId,
      },
    });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === "number") return e as NextResponse;
    console.error('Get analytics error:', e);
    return NextResponse.json({ error: '获取学情数据失败' }, { status: 500 });
  }
}
