import type { answer, gradingTask } from '@/storage/database/shared/schema';

type Answer = Pick<typeof answer.$inferSelect, 'id' | 'question_id' | 'is_submitted' | 'returned'>;
type Grade = Pick<typeof gradingTask.$inferSelect, 'id' | 'answer_id' | 'question_id' | 'status' |
  'completed_at' | 'teacher_override_score' | 'total_score'>;

export function studentResult<T extends Grade>(ids: number[], answers: Answer[], grades: T[]) {
  const current = new Map(answers.map(a => [a.question_id, a]));
  const returned = ids.some(id => current.get(id)?.returned);
  const submitted = !returned && ids.length > 0 && ids.every(id => current.get(id)?.is_submitted);
  const latest = new Map<number,T>();
  for (const grade of grades) {
    const row = current.get(grade.question_id);
    if (!row?.is_submitted || row.returned || grade.status !== 'completed' || grade.answer_id !== row.id) continue;
    const previous = latest.get(grade.question_id);
    if (!previous || (grade.completed_at ?? '') > (previous.completed_at ?? '') ||
        (grade.completed_at === previous.completed_at && grade.id > previous.id)) latest.set(grade.question_id, grade);
  }
  const complete = submitted && ids.every(id => latest.has(id));
  const score = complete ? ids.reduce((sum,id) => {
    const g = latest.get(id)!;
    return sum + (g.teacher_override_score ?? g.total_score ?? 0);
  }, 0) : null;
  return { submitted, returned, complete, score, latest };
}

export function draftKeyFor(studentId: number, assignmentId: number) {
  return `tracinglight_draft_${studentId}_${assignmentId}`;
}

export function restoreDraft(ids: number[], server: Record<number,string>, raw: string | null) {
  const result = { ...server };
  if (!raw) return result;
  try {
    const draft: unknown = JSON.parse(raw);
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return result;
    for (const id of ids) {
      const value = (draft as Record<number,unknown>)[id];
      if (typeof value === 'string') result[id] = value;
    }
  } catch { /* Fall back to the server version. */ }
  return result;
}

export function choiceOptions(raw: unknown): unknown[] {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return []; }
  }
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'object') return [];
  return Object.entries(raw).filter(([key,text]) => /^[A-Z]$/.test(key) && typeof text === 'string')
    .sort(([a],[b]) => a.localeCompare(b)).map(([key,text]) => ({ key, text: key + '、' + text }));
}
