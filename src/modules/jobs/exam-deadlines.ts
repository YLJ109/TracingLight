import { sql } from 'drizzle-orm';
import { finalizeExamSubmission } from '@/lib/exam-submit';
import { getDb, saveDb } from '@/storage/database/db';

const batchSize = 16;
type Candidate = {id:number; deadline:string};

// Only the new entry and heartbeat handlers create these durable events. Legacy attempts stay untouched.
function due(now:string) {
  return sql`SELECT a.id, a.deadline FROM exam_attempt a
    INNER JOIN exam e ON e.id=a.exam_id
    INNER JOIN exam_enroll r ON r.id=a.enroll_id AND r.exam_id=a.exam_id AND r.student_id=a.student_id
    INNER JOIN user s ON s.id=a.student_id AND s.role='student' AND s.is_active=1
    INNER JOIN user t ON t.id=e.teacher_id AND t.role='teacher' AND t.is_active=1
    INNER JOIN course c ON c.id=e.course_id AND c.teacher_id=t.id
    WHERE a.status='in_progress' AND a.deadline <= ${now}
      AND a.submitted_at IS NULL AND a.submitted_via IS NULL AND a.started_at < a.deadline
      AND e.status IN ('active','scheduled') AND e.auto_submit=1 AND e.grades_published=0
      AND julianday(e.start_at)<=julianday(a.started_at) AND julianday(a.deadline)<=julianday(${now})
      AND r.allow=1 AND r.enroll_status='normal' AND coalesce(r.class_id,c.class_id)=s.class_id
      AND EXISTS (SELECT 1 FROM course taught WHERE taught.teacher_id=t.id AND taught.class_id=s.class_id)
      AND (NOT EXISTS (SELECT 1 FROM course_roster_policy p WHERE p.course_id=c.id AND p.manual=1)
        OR (s.class_id=c.class_id AND EXISTS (SELECT 1 FROM course_member m WHERE m.course_id=c.id AND m.student_id=s.id)))
      AND EXISTS (SELECT 1 FROM exam_proctor_event p WHERE p.attempt_id=a.id AND p.exam_id=a.exam_id
        AND p.student_id=a.student_id AND p.created_at BETWEEN a.started_at AND a.deadline
        AND p.type IN ('entry','reentry','session_heartbeat'))
      AND NOT EXISTS (SELECT 1 FROM exam_answer x WHERE x.attempt_id=a.id
          AND (x.exam_id<>a.exam_id OR x.student_id<>a.student_id
            OR EXISTS (SELECT 1 FROM exam_grading g WHERE g.answer_id=x.id)))`;
}

export function createExamDeadlineWorker() {
  let indexed = false;
  let cursor: Candidate | undefined;
  let busy = false;
  let dirty = false;
  return async function processExamDeadlines() {
    if (busy) return;
    busy = true;
    try {
      if (!indexed) {
        getDb().run(sql`CREATE INDEX IF NOT EXISTS ea_open_deadline_idx ON exam_attempt(deadline,id) WHERE status='in_progress'`);
        indexed = true;
      }
      const now = new Date().toISOString();
      const after = cursor ? sql` AND (a.deadline,a.id)>(${cursor.deadline},${cursor.id})` : sql.empty();
      const rows = getDb().all<Candidate>(sql`${due(now)} ${after} ORDER BY a.deadline,a.id LIMIT ${batchSize}`);
      // Advance even when a malformed paper rolls back. Retry on the next traversal.
      cursor = rows.length === batchSize ? rows[rows.length-1] : undefined;
      for (const row of rows) {
        try {
          const guard = sql`EXISTS (${due(now)} AND a.id=${row.id} AND a.deadline=${row.deadline})`;
          const result = await finalizeExamSubmission(row.id,'exceed',[],undefined,guard);
          if (result.submitted) dirty = true;
        } catch {
          console.error('到期交卷事务失败，稍后重试，考次编号',row.id);
        }
      }
      if (dirty) {
        saveDb();
        dirty = false;
      }
    } finally {
      busy = false;
    }
  };
}
