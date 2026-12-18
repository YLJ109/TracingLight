import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { getDb, saveDb } from '@/storage/database/db';
import { exam, examAnswer, examAttempt, examGrading, user } from '@/storage/database/shared/schema';

const runtime = globalThis as typeof globalThis & { __TL_EXAM_BUSY?: boolean };

/** 单写进程中串行消费。任务完成前保持 queued，服务重启后可从磁盘继续。 */
export async function processExamGradingJobs() {
  if (runtime.__TL_EXAM_BUSY) return;
  runtime.__TL_EXAM_BUSY = true;
  try {
    const db = getDb();
    const tasks = db.select({grade:examGrading, teacherId:exam.teacher_id, courseId:exam.course_id,
      via:examAttempt.submitted_via, active:user.is_active,role:user.role}).from(examGrading)
      .innerJoin(exam,eq(exam.id,examGrading.exam_id))
      .innerJoin(examAnswer,eq(examAnswer.id,examGrading.answer_id))
      .innerJoin(examAttempt,eq(examAttempt.id,examAnswer.attempt_id))
      .innerJoin(user,eq(user.id,exam.teacher_id))
      .where(and(eq(examGrading.status,'queued'),isNull(examGrading.teacher_override_score)))
      .orderBy(sql`case when ${examGrading.question_type} in ('single_choice','multiple_choice','multi_choice','judgment') then 0 else 1 end`,
        asc(examGrading.id)).limit(64).all();
    if (!tasks.length) return;
    // 服务器启动时 Next 尚未初始化请求上下文，按需加载依赖 Next 的批改模块。
    const { gradeExamQuestion } = await import('@/lib/exam-grading');
    for (const {grade,teacherId,courseId,active,role,via} of tasks) {
      const available = and(eq(examGrading.id,grade.id),eq(examGrading.status,'queued'),isNull(examGrading.teacher_override_score));
      if (!db.select({id:examGrading.id}).from(examGrading).where(available).get()) continue;
      try {
        if (!active || role!=='teacher') throw new Error('EXAM_TEACHER_INACTIVE');
        await gradeExamQuestion(grade,{courseId,actor:via==='terminate' ? {userId:teacherId,role:'teacher'} : {userId:grade.student_id,role:'student'}});
      } catch {
        // 模型超时或题目变化时留给教师重试或手动评分，避免反复请求模型。
        db.update(examGrading).set({status:'pending'}).where(available).run();
        console.warn('考试自动批改转人工复核',grade.id);
      }
      if (!['single_choice','multiple_choice','multi_choice','judgment'].includes(grade.question_type)) saveDb();
      await new Promise<void>(resolve=>setImmediate(resolve));
    }
    saveDb();
  } finally {
    runtime.__TL_EXAM_BUSY=false;
  }
}
