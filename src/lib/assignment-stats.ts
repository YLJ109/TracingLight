import type { answer, gradingTask, user } from '@/storage/database/shared/schema';

type Learner = Pick<typeof user.$inferSelect, 'id' | 'real_name' | 'student_level'>;
type Submission = Pick<typeof answer.$inferSelect, 'id' | 'student_id' | 'question_id' | 'is_submitted' | 'returned'>;
type Grade = Pick<typeof gradingTask.$inferSelect, 'id' | 'student_id' | 'question_id' | 'answer_id' |
  'completed_at' | 'total_score' | 'teacher_override_score' | 'full_score'>;

export function assignmentStats(members: Learner[], ids: number[], submissions: Submission[], completed: Grade[]) {
  const questions = new Set(ids);
  const submitted = new Map<number, Map<number, number>>();
  const grades = new Map<number, Map<number, Grade>>();
  for (const row of submissions) {
    if (!row.is_submitted || row.returned || !questions.has(row.question_id)) continue;
    const entries = submitted.get(row.student_id) ?? new Map<number, number>();
    entries.set(row.question_id, row.id);
    submitted.set(row.student_id, entries);
  }
  for (const grade of completed) {
    if (submitted.get(grade.student_id)?.get(grade.question_id) !== grade.answer_id) continue;
    const entries = grades.get(grade.student_id) ?? new Map<number, Grade>();
    const prev = entries.get(grade.question_id);
    if (!prev || (grade.completed_at ?? '') > (prev.completed_at ?? '') ||
        (grade.completed_at === prev.completed_at && grade.id > prev.id)) entries.set(grade.question_id, grade);
    grades.set(grade.student_id, entries);
  }
  return members.map(stu => {
    const rows = [...(grades.get(stu.id)?.values() ?? [])];
    const totalScore = rows.reduce((sum, g) => sum + (g.teacher_override_score ?? g.total_score ?? 0), 0);
    const totalFull = rows.reduce((sum, g) => sum + (g.full_score ?? 0), 0);
    const submittedCount = submitted.get(stu.id)?.size ?? 0;
    const status: 'completed' | 'submitted' | 'pending' = !submittedCount ? 'pending'
      : rows.length === questions.size ? 'completed' : 'submitted';
    return {
      studentId: stu.id, studentName: stu.real_name, studentLevel: stu.student_level ?? '',
      totalQuestions: questions.size, completedCount: rows.length, submittedCount, totalScore, totalFull,
      avgScore: totalFull > 0 ? Math.round(totalScore / totalFull * 1000) / 10 : 0, status,
    };
  });
}

export type StudentStat = ReturnType<typeof assignmentStats>[number];

export function scoreDistribution(scores: number[], full: number) {
  const bands = [
    { label: '≥90%', min: 90, color: 'bg-green-500', count: 0 },
    { label: '80–<90%', min: 80, color: 'bg-blue-500', count: 0 },
    { label: '70–<80%', min: 70, color: 'bg-amber-500', count: 0 },
    { label: '60–<70%', min: 60, color: 'bg-orange-500', count: 0 },
    { label: '<60%', min: 0, color: 'bg-red-500', count: 0 },
  ];
  if (full > 0) for (const score of scores) {
    const band = bands.find(b => score * 100 >= b.min * full);
    if (band) band.count++;
  }
  return bands;
}

/** Display only. The submission transaction still checks deadlines and individual returns. */
export function assignmentPhase(work:{status:string|null;start_time:string|null;end_time:string|null},now=Date.now()) {
  if (work.status==='draft') return 'draft';
  if (work.status==='closed' || (work.end_time && Date.parse(work.end_time)<now)) return 'closed';
  if (work.start_time && Date.parse(work.start_time)>now) return 'scheduled';
  return 'published';
}
