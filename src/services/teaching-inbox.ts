import { assignmentStats } from '@/lib/assignment-stats';
import type { assignment, course } from '@/storage/database/shared/schema';

type Work = Pick<typeof assignment.$inferSelect, 'id' | 'course_id' | 'title' | 'question_ids' | 'grades_published' | 'review_mode'>;
type Course = Pick<typeof course.$inferSelect, 'id' | 'name' | 'class_id'>;
type StatsInputs = Parameters<typeof assignmentStats>;
type Learner = StatsInputs[0][number] & {class_id:number|null};

export interface TeachingTask {
  id:number;
  title:string;
  course:string;
  action:'grade' | 'review' | 'publish';
  count:number;
  studentId:number;
}

function byAssignment<T extends {assignment_id:number}>(rows:T[]) {
  const groups = new Map<number,T[]>();
  for (const row of rows) {
    const group = groups.get(row.assignment_id) ?? [];
    group.push(row);
    groups.set(row.assignment_id, group);
  }
  return groups;
}

// 输入已按教师和筛选条件限定范围，作业沿用截止时间顺序，未批完的提交优先。
export function teachingInbox(works:Work[], courses:Course[], members:Learner[],
  submissions:(StatsInputs[2][number] & {assignment_id:number;release_pending?:boolean})[],
  completed:(StatsInputs[3][number] & {assignment_id:number})[], selections=new Map<number,Set<number>>()) {
  const answers = byAssignment(submissions);
  const grades = byAssignment(completed);
  const tasks:TeachingTask[] = [];
  for (const work of works) {
    const group = courses.find(c => c.id === work.course_id);
    const rows = answers.get(work.id);
    if (!group?.class_id || !rows || !Array.isArray(work.question_ids)) continue;
    const stats = assignmentStats(members.filter(m => m.class_id === group.class_id && (selections.get(group.id)?.has(m.id) ?? true)),
      work.question_ids, rows, grades.get(work.id) ?? []);
    const pending = stats.filter(s => s.status === 'submitted');
    const held = new Set(rows.filter(r=>r.release_pending).map(r=>r.student_id));
    const ready = pending.length ? pending : stats.filter(s=>s.status==='completed' && (!work.grades_published || held.has(s.studentId)));
    if (!ready.length) continue;
    tasks.push({
      id:work.id, title:work.title, course:group.name, count:ready.length, studentId:ready[0].studentId,
      action:pending.length ? 'grade' : work.review_mode === 'teacher_review' ? 'review' : 'publish',
    });
  }
  const priority = {grade:0, review:1, publish:2};
  return tasks.sort((a,b) => priority[a.action] - priority[b.action]);
}
