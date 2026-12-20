import { eq } from 'drizzle-orm';
import { getDb, getSqlite } from '../db';
import { assignment, exam, gradingTask, examAppeal, examEnroll, errorBook, examAttempt, studyPlan, question } from '../shared/schema';
import { studentExams, studentWork } from '../../../services/student-coursework';
import { order, workState } from '../../../features/assignments/work-state';
import type { DemoContext } from './context';

function requireStates(label:string, actual: (string | null)[], expected: string[]) {
  const missing = expected.filter(state => !actual.includes(state));
  if (missing.length) throw Error(label + '缺少状态 ' + missing.join(', '));
}

function rejectRows(label:string, sql:string) {
  if (getSqlite().exec(sql + ' LIMIT 1').length) throw Error('演示库一致性检查失败：' + label);
}

/** 只在刚生成的暂存库上运行。失败时 initialize 不发布文件。 */
export function verify(ctx:DemoContext, scenarios:boolean) {
  const db = getDb();
  const tasks = db.select().from(assignment).all();
  const exams = db.select().from(exam).all();
  // 实验报告作业允许单题（1 道 attachment 题），其余作业仍须满足 20~30 题。
  const labQuestionIds = new Set(db.select({id:question.id}).from(question)
    .where(eq(question.question_type,'attachment')).all().map(r=>r.id));
  for (const paper of [...tasks,...exams]) {
    const ids = paper.question_ids as number[];
    const scores = paper.question_scores as Record<number,number>;
    const labReport = ids.length === 1 && labQuestionIds.has(ids[0]);
    const short = ids.length>=20 && ids.length<=30;
    const long = 'exam_type' in paper && ids.length>=50 && ids.length<=60;
    if ((!short && !long && !labReport) || ids.length !== new Set(ids).size ||
        !scores || ids.length !== Object.keys(scores).length || ids.some(id=>!(scores[id]>0)) ||
        paper.total_score !== 100 || ids.reduce((n,id)=>n+scores[id],0)!==100) {
      throw Error('题量或分值异常：' + paper.title);
    }
    const [start,end] = 'start_at' in paper ? [paper.start_at,paper.end_at] : [paper.start_time,paper.end_time];
    if (!start || !end || !(Date.parse(end)>Date.parse(start)) || (!scenarios && Date.parse(end)<=ctx.now)) {
      throw Error('时间异常：' + paper.title);
    }
  }
  for (const [table, response, grades, id] of [
    ['assignment','answer','grading_task','assignment_id'],
    ['exam','exam_answer','exam_grading','exam_id'],
  ]) {
    rejectRows(table+' 题目、课程或教师不匹配', `
      SELECT 1 FROM ${table} t JOIN course c ON c.id=t.course_id JOIN json_each(t.question_ids) i
      LEFT JOIN question q ON q.id=i.value
      WHERE q.id IS NULL OR q.course_id!=t.course_id OR t.teacher_id!=c.teacher_id`);
    rejectRows(table+' 答题范围错误', `
      SELECT 1 FROM ${response} a JOIN ${table} t ON t.id=a.${id} JOIN user u ON u.id=a.student_id
      JOIN course c ON c.id=t.course_id
      WHERE u.role!='student' OR u.class_id IS NOT c.class_id
      OR NOT EXISTS(SELECT 1 FROM json_each(t.question_ids) WHERE value=a.question_id)`);
    rejectRows(table+' 批改与答卷或分值不一致', `
      SELECT 1 FROM ${grades} g JOIN ${response} a ON a.id=g.answer_id
      JOIN ${table} t ON t.id=a.${id} JOIN question q ON q.id=a.question_id
      WHERE a.student_id!=g.student_id OR a.question_id!=g.question_id OR a.${id}!=g.${id}
      OR q.knowledge_point_id!=g.knowledge_point_id OR q.question_type!=g.question_type
      OR g.full_score IS NOT (SELECT value FROM json_each(t.question_scores) WHERE key=CAST(a.question_id AS TEXT))
      OR (g.status='completed' AND g.total_score IS NULL)
      OR g.total_score NOT BETWEEN 0 AND g.full_score OR g.teacher_override_score NOT BETWEEN 0 AND g.full_score`);
  }
  rejectRows('报名名单或答卷关联错误', `
    SELECT 1 FROM exam_enroll e JOIN user u ON u.id=e.student_id
    LEFT JOIN exam_attempt a ON a.enroll_id=e.id
    WHERE u.class_id IS NOT e.class_id OR u.role!='student' OR e.exam_id!=a.exam_id OR a.student_id!=e.student_id`);
  if (getSqlite().exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='grading_job'").length) {
    rejectRows('存在后台待执行任务', "SELECT 1 FROM grading_job WHERE status IN ('queued','running')");
  }
  if (scenarios) {
    const visible = studentWork(3,ctx.now);
    requireStates('学生作业',visible.map(a=>workState(a,ctx.now)),order);
    requireStates('学生考试',studentExams(3,ctx.now).map(e=>e.state),
      ['open','upcoming','in_progress','submitted','result','closed']);
    requireStates('教师考试',exams.filter(e=>e.teacher_id===1).map(e=>e.status),
      ['draft','scheduled','active','closed']);
    requireStates('作业批改',db.selectDistinct({s:gradingTask.status}).from(gradingTask).all().map(r=>r.s),
      ['pending','processing','completed','failed','superseded']);
    requireStates('考试申诉',db.selectDistinct({s:examAppeal.status}).from(examAppeal).all().map(r=>r.s),
      ['pending','resolved','rejected']);
    requireStates('考试名单',db.selectDistinct({s:examEnroll.enroll_status}).from(examEnroll).all().map(r=>r.s),
      ['normal','absent','deferred']);
    requireStates('答卷',db.selectDistinct({s:examAttempt.status}).from(examAttempt).all().map(r=>r.s),
      ['in_progress','submitted','auto_submitted','terminated']);
    requireStates('错题',db.selectDistinct({s:errorBook.review_status}).from(errorBook).all().map(r=>r.s),
      ['pending','reviewing','mastered']);
    requireStates('计划',db.selectDistinct({s:studyPlan.status}).from(studyPlan).all().map(r=>r.s),
      ['pending','completed']);
    if (visible.some(a=>!a.grades_published && a.my_score!=null)) throw Error('未公布的作业泄露分数');
  }
  return {tasks:tasks.length, exams:exams.length};
}
