import { createHash } from 'node:crypto';
import { and, eq, gt, inArray, lte, or, sql } from 'drizzle-orm';
import { getDb, saveDb } from '@/storage/database/db';
import { assignment, course, user } from '@/storage/database/shared/schema';
import { gradingVersion } from '@/services/grading-version';
import { gradingExecution } from './execution';
import { gradingJobs } from './schema';
import { processExamGradingJobs } from './exam-grading';
import { createExamDeadlineWorker } from './exam-deadlines';

function ensureSchema() {
  getDb().run(sql.raw(`CREATE TABLE IF NOT EXISTS grading_job (
    id TEXT PRIMARY KEY, teacher_id INTEGER NOT NULL, assignment_id INTEGER NOT NULL,
    student_id INTEGER NOT NULL, version TEXT NOT NULL, status TEXT NOT NULL,
    result TEXT, error TEXT, lease INTEGER NOT NULL DEFAULT 0, attempt INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL)`));
  getDb().run(sql.raw('CREATE INDEX IF NOT EXISTS grading_job_teacher ON grading_job(teacher_id, status, created_at)'));
  getDb().run(sql.raw('CREATE INDEX IF NOT EXISTS grading_job_ready ON grading_job(status, lease, created_at)'));
}

export function enqueueGrading(teacherId: number, assignmentId: number, studentId: number, persist = true) {
  ensureSchema();
  const db = getDb();
  const version = gradingVersion(db, assignmentId, studentId);
  const id = createHash('sha256').update(`${teacherId}:${assignmentId}:${studentId}:${version}`).digest('hex');
  db.insert(gradingJobs).values({ id, teacherId, assignmentId, studentId, version, status: 'queued', createdAt: Date.now() })
    .onConflictDoNothing().run();
  db.update(gradingJobs).set({ status: 'queued', result: null, error: null, createdAt: sql`max(created_at + 1, ${Date.now()})` }).where(and(eq(gradingJobs.id, id),
    or(eq(gradingJobs.status, 'failed'), eq(gradingJobs.status, 'partial')))).run();
  if (persist) { saveDb(); gradingChanged(teacherId); }
  return db.select().from(gradingJobs).where(eq(gradingJobs.id, id)).get()!;
}

export function activeGradingJobs(teacherId: number) {
  ensureSchema();
  return getDb().select({
    id: gradingJobs.id, assignmentId: gradingJobs.assignmentId, studentId: gradingJobs.studentId,
  }).from(gradingJobs)
    .innerJoin(assignment, eq(assignment.id, gradingJobs.assignmentId))
    .innerJoin(course, eq(course.id, assignment.course_id))
    .innerJoin(user, eq(user.id, gradingJobs.studentId))
    .where(and(eq(gradingJobs.teacherId, teacherId), eq(assignment.teacher_id, teacherId),
      eq(course.teacher_id, teacherId), eq(user.class_id, course.class_id),
      eq(user.is_active, true), eq(user.role, 'student'),
      inArray(gradingJobs.status, ['queued', 'running'])))
    .orderBy(gradingJobs.createdAt, gradingJobs.id).all();
}

export function readGradingJob(id: string) {
  ensureSchema();
  return getDb().select().from(gradingJobs).where(eq(gradingJobs.id, id)).get();
}

// The custom server and Next route can load separate copies of this module.
const runtime = globalThis as unknown as {
  __TL_JOB_TIMER?: NodeJS.Timeout;
  __TL_JOB_BUSY?: boolean;
  __TL_JOB_LISTENERS?: Set<(teacherId: number) => void>;
};
const listeners = runtime.__TL_JOB_LISTENERS ??= new Set();

export function subscribeGrading(teacherId: number, notify: () => void) {
  const listener = (owner: number) => { if (owner === teacherId) notify(); };
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function gradingChanged(teacherId: number) {
  for (const listener of listeners) listener(teacherId);
}

export async function processGradingJobs() {
  if (runtime.__TL_JOB_BUSY) return;
  runtime.__TL_JOB_BUSY = true;
  let heartbeat: NodeJS.Timeout | undefined;
  try {
    ensureSchema();
    const db = getDb();
    const now = Date.now();
    const available = or(eq(gradingJobs.status, 'queued'), and(eq(gradingJobs.status, 'running'), lte(gradingJobs.lease, now)));
    const job = db.transaction(tx => {
      const row = tx.select().from(gradingJobs).where(available).orderBy(gradingJobs.createdAt).get();
      if (!row) return undefined;
      return tx.update(gradingJobs).set({ status: 'running', lease: now + 60000, attempt: row.attempt + 1 })
        .where(and(eq(gradingJobs.id, row.id), available)).returning().get();
    });
    if (!job) return;
    saveDb();
    gradingChanged(job.teacherId);
    // 即使下一次领取尚未发生，已过期的执行者也不能续租或写终态。
    const activeLease = () => and(eq(gradingJobs.id, job.id), eq(gradingJobs.attempt, job.attempt),
      eq(gradingJobs.status, 'running'), gt(gradingJobs.lease, Date.now()));
    heartbeat = setInterval(() => {
      try { db.update(gradingJobs).set({ lease: Date.now() + 60000 }).where(activeLease()).run(); saveDb(); } catch { /* Next tick retries. */ }
    }, 15000);
    heartbeat.unref();
    try {
      if (gradingVersion(db, job.assignmentId, job.studentId) !== job.version) throw new Error('批改输入已变化，请重新提交批改');
      const teacher = db.select().from(user).where(eq(user.id, job.teacherId)).get();
      if (!teacher?.is_active || teacher.role !== 'teacher') throw new Error('教师权限已失效');
      const { runBatchGrading } = await import('@/services/batch-grading.service');
      const response = await gradingExecution.run({
        key: job.id + ':' + job.createdAt,
        assertCurrent() {
          const current = db.select({ id: gradingJobs.id }).from(gradingJobs).where(activeLease()).get();
          if (!current) throw new Error('GRADING_LEASE_LOST');
          if (gradingVersion(db, job.assignmentId, job.studentId) !== job.version) throw new Error('GRADING_INPUT_CHANGED');
        },
      }, () => runBatchGrading({ userId: teacher.id, username: teacher.username,
        role: 'teacher', classId: teacher.class_id, studentLevel: teacher.student_level },
      { assignment_id: job.assignmentId, student_id: job.studentId }));
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || '批改失败');
      const partial = Number(result.data?.failed_count) > 0;
      db.update(gradingJobs).set({ status: partial ? 'partial' : 'succeeded', result: result.data, lease: 0 }).where(activeLease()).run();
    } catch (error) {
      db.update(gradingJobs).set({ status: 'failed', error: error instanceof Error ? error.message.slice(0, 120) : '批改失败', lease: 0 }).where(activeLease()).run();
    }
    saveDb();
    gradingChanged(job.teacherId);
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    runtime.__TL_JOB_BUSY = false;
  }
}

export function startGradingJobs() {
  if (runtime.__TL_JOB_TIMER) return;
  const deadlines = createExamDeadlineWorker();
  const sweep = () => void deadlines().catch(() => console.error('到期交卷队列异常，请检查数据库状态'));
  sweep();
  runtime.__TL_JOB_TIMER = setInterval(() => {
    sweep();
    void processGradingJobs().catch(() => console.error('批改队列执行异常，请检查数据库状态'));
    void processExamGradingJobs().catch(() => console.error('考试批改队列执行异常，请检查数据库状态'));
  }, 2000);
  runtime.__TL_JOB_TIMER.unref();
}
