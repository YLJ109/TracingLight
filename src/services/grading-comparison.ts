import { and, eq, exists, gt, inArray, sql } from 'drizzle-orm';
import { selectedCourseMember } from '@/lib/course-access';
import { getDb } from '@/storage/database/db';
import { answer, assignment, course, gradingTask as task, reviewRecord, user } from '@/storage/database/shared/schema';

// Rank before checking the teacher's review. An older reviewed task must not
// reappear when a newer grading of the same answer still awaits confirmation.
function reviewedGrades(teacherId:number) {
  const db=getDb();
  const review=db.select({id:reviewRecord.id}).from(reviewRecord).where(and(
    eq(reviewRecord.grading_task_id,task.id),eq(reviewRecord.reviewer_id,teacherId),
    eq(reviewRecord.reviewer_role,'teacher'),eq(reviewRecord.final_score,task.teacher_override_score),
    eq(reviewRecord.ai_score,task.total_score),
  ));
  const ranked=db.select({
    courseName:course.name,questionType:task.question_type,fullScore:task.full_score,
    suggested:task.total_score,confirmed:task.teacher_override_score,
    position:sql<number>`row_number() over (partition by ${answer.id}
      order by julianday(${task.completed_at}) desc, ${task.id} desc)`.as('position'),
    reviewed:sql<number>`${exists(review)}`.as('reviewed'),
  }).from(task)
    .innerJoin(assignment,eq(task.assignment_id,assignment.id))
    .innerJoin(course,eq(course.id,assignment.course_id))
    .innerJoin(user,eq(user.id,task.student_id))
    .innerJoin(answer,eq(answer.id,task.answer_id))
    .where(and(
      eq(course.teacher_id,teacherId),eq(assignment.teacher_id,teacherId),
      eq(user.class_id,course.class_id),eq(user.is_active,true),eq(user.role,'student'),selectedCourseMember(),
      eq(answer.assignment_id,task.assignment_id),eq(answer.question_id,task.question_id),
      eq(answer.student_id,user.id),eq(answer.is_submitted,true),eq(answer.returned,false),
      eq(answer.student_answer,task.student_answer),sql`length(trim(${answer.student_answer})) > 0`,
      sql`(${answer.submitted_at} is null or julianday(${answer.submitted_at}) <= julianday(${task.completed_at}))`,
      eq(task.status,'completed'),
    )).as('ranked');
  const delta=sql`(${ranked.suggested} - ${ranked.confirmed})`;
  return db.select({
    courseName:ranked.courseName,questionType:ranked.questionType,fullScore:ranked.fullScore,
    suggested:ranked.suggested,confirmed:ranked.confirmed,
    delta:sql<number>`${delta}`.as('delta'),
    normalizedGap:sql<number>`abs(${delta}) * 100.0 / ${ranked.fullScore}`.as('normalized_gap'),
  }).from(ranked).where(and(
    eq(ranked.position,1),eq(ranked.reviewed,1),
    inArray(ranked.questionType,['short_answer','programming','essay']),
    gt(ranked.fullScore,0),sql`${ranked.suggested} between 0 and ${ranked.fullScore}`,
    sql`${ranked.confirmed} between 0 and ${ranked.fullScore}`,
  )).as('reviewed_grades');
}

export function gradingComparison(teacherId:number) {
  const grades=reviewedGrades(teacherId);
  return getDb().select({
    samples:sql<number>`count(*)`,
    same:sql<number>`count(*) filter (where ${grades.delta}=0)`,
    higher:sql<number>`count(*) filter (where ${grades.delta}>0)`,
    lower:sql<number>`count(*) filter (where ${grades.delta}<0)`,
    meanAbsoluteGap:sql<number|null>`round(avg(${grades.normalizedGap}), 1)`,
  }).from(grades).get()!;
}

export function gradingComparisonRows(teacherId:number) {
  const grades=reviewedGrades(teacherId);
  return getDb().select({
    courseName:grades.courseName,questionType:grades.questionType,fullScore:grades.fullScore,
    suggested:grades.suggested,confirmed:grades.confirmed,
    absoluteGap:sql<number>`round(abs(${grades.delta}), 10)`,
    normalizedGap:sql<number>`round(${grades.normalizedGap}, 10)`,
  }).from(grades).orderBy(grades.courseName,grades.questionType,grades.fullScore,grades.suggested,grades.confirmed).all();
}

export type GradingComparison = ReturnType<typeof gradingComparison>;
