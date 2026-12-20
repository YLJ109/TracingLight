import { canStart } from '@/lib/exam-core';
import { studentResult } from '@/lib/student-assignment';
import type { Work } from '@/features/assignments/work-state';
import { getDb } from '@/storage/database/db';
import { assignment, answer, gradingTask, course, exam, examEnroll, examAttempt, question } from '@/storage/database/shared/schema';
import { eq, desc, and, inArray, ne } from 'drizzle-orm';
import { studentCourseIds } from '@/lib/course-access';
import { isLabReportQuestion } from '@/lib/assignment-kind';

// 同一学生的课程卡片和作业列表共用提交状态与成绩公布规则。
export function studentWork(sid:number, now=Date.now()) {
    const db = getDb();
    const accessibleIds = studentCourseIds(sid).all().map(row=>row.id);
    const assignments = db.select()
      .from(assignment)
      .where(and(
        inArray(assignment.course_id, accessibleIds.length ? accessibleIds : [-1]),
        ne(assignment.status, 'draft'),
      ))
      .orderBy(desc(assignment.created_at))
      .all();

    // Batch-get courses
    const courseIds = [...new Set(assignments.map((a) => a.course_id))];
    let courseMap = new Map<number, typeof course.$inferSelect>();
    if (courseIds.length > 0) {
      const courses = db.select().from(course).where(inArray(course.id, courseIds)).all();
      courseMap = new Map(courses.map((c) => [c.id, c]));
    }

    const ids = assignments.map(a => a.id);
    const answers = db.select({
      id: answer.id, assignment_id: answer.assignment_id, question_id: answer.question_id,
      is_submitted: answer.is_submitted, returned: answer.returned, release_pending:answer.release_pending,
    }).from(answer).where(and(eq(answer.student_id,sid), inArray(answer.assignment_id, ids))).all();
    const grades = db.select({
      id: gradingTask.id, answer_id: gradingTask.answer_id, assignment_id: gradingTask.assignment_id,
      question_id: gradingTask.question_id, status: gradingTask.status, completed_at: gradingTask.completed_at,
      total_score: gradingTask.total_score, teacher_override_score: gradingTask.teacher_override_score,
    }).from(gradingTask).where(and(eq(gradingTask.student_id,sid), eq(gradingTask.status, 'completed'),
      inArray(gradingTask.assignment_id, ids))).all();
    const allQuestionIds = [...new Set(assignments.flatMap(a => (a.question_ids as number[]) || []))];
    const labQuestionIds = new Set<number>();
    if (allQuestionIds.length) {
      const rows = db.select({ id: question.id, question_type: question.question_type, source:question.source, options:question.options })
        .from(question).where(inArray(question.id, allQuestionIds)).all();
      for (const row of rows) if (isLabReportQuestion(row)) labQuestionIds.add(row.id);
    }
    return assignments.map(asgn => {
      const questions = (asgn.question_ids as number[]) || [];
      const questionCount = questions.length;
      const { submitted: isSubmitted, returned: isReturned, complete: allGraded, score: myScore } =
        studentResult(questions, answers.filter(a => a.assignment_id === asgn.id), grades.filter(g => g.assignment_id === asgn.id));
      const gradesPublished = !!asgn.grades_published && allGraded && !answers.some(a=>a.assignment_id===asgn.id && a.release_pending);

      let status: Work['status'];
      if (isReturned) {
        status = 'returned';
      } else if (allGraded) {
        status = 'graded';
      } else if (isSubmitted) {
        status = 'submitted';
      } else if ((asgn.status === 'closed' && !asgn.allow_resubmit) || (asgn.end_time && now > Date.parse(asgn.end_time) && !asgn.allow_resubmit)) {
        // 已超过截止时间且未提交、未开放补交 → 已截止（只能阅读，不能作答）
        status = 'expired';
      } else {
        status = 'pending';
      }

      return {
        id: asgn.id,
        title: asgn.title,
        course_name: courseMap.get(asgn.course_id)?.name || '',
        course_id: asgn.course_id,
        total_score: asgn.total_score ?? 100,
        start_time: asgn.start_time,
        end_time: asgn.end_time,
        question_count: questionCount,
        is_lab_report: questions.some(id => labQuestionIds.has(id)),
        status,
        my_score: (allGraded && gradesPublished) ? myScore ?? undefined : undefined,
        grades_published: gradesPublished,
        is_submitted: isSubmitted,
        returned: isReturned,
      };
    });
}

// 已发布考试以考试名单为准，退选后仍保留历史考试入口。
export function studentExams(studentId:number,nowMs=Date.now()) {
  const db = getDb();

  const enrolls = db.select({ exam_id: examEnroll.exam_id, enroll: examEnroll.id, allow: examEnroll.allow, enroll_status: examEnroll.enroll_status })
    .from(examEnroll).where(eq(examEnroll.student_id, studentId)).all();
  if (enrolls.length === 0) return [];

  // 向学生隐藏未发布的草稿考试
  const list = db.select().from(exam)
    .where(and(inArray(exam.id, enrolls.filter(e => e.allow !== false && e.enroll_status !== 'absent').map(e => e.exam_id)), ne(exam.status, 'draft'))).all();
  const attempts = db.select().from(examAttempt).where(eq(examAttempt.student_id, studentId)).all();
  const courseNames = new Map<number, string>();
  (db.select({ id: course.id, name: course.name }).from(course).all()).forEach((c) => courseNames.set(c.id, c.name));

  return list.map((e) => {
    const attempt = attempts.find((a) => a.exam_id === e.id) || null;
    return {
      ...e,
      course_name: courseNames.get(e.course_id) || '',
      attempt_status: attempt?.status || null,
      attempt_deadline: attempt?.deadline || null,
      total_score: e.total_score,
      state: computeExamState(e, attempt, nowMs),
    } as const;
  });
}

type ExamState = 'open' | 'in_progress' | 'submitted' | 'result' | 'closed' | 'upcoming';

function computeExamState(e: typeof exam.$inferSelect, attempt: typeof examAttempt.$inferSelect | null, nowMs: number): ExamState {
  if (attempt && (attempt.status === 'submitted' || attempt.status === 'auto_submitted' || attempt.status === 'terminated')) {
    return e.grades_published ? 'result' : 'submitted';
  }
  const access = canStart(e, nowMs, attempt ?? undefined);
  if (!access.ok) return access.reason === 'not_started' ? 'upcoming' : 'closed';
  return attempt ? 'in_progress' : 'open';
}
