import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '../db';
import { course, exam, examEnroll, examSchedule, question, user } from '../shared/schema';
import { assemblePaper } from '../../../features/exams/assemble-paper';
import { defaultProctorConfig } from '../../../lib/exam-core';
import { allocateScores } from '../../../lib/score-allocator';
import { courseStudentIds } from '../../../lib/course-access';
import type { DemoContext } from './context';
import { recordAttempt } from './exam-results';

type Phase = 'draft'|'scheduled'|'open'|'resume'|'marking'|'release'|'review'|'expired'|'automatic'|'terminated'|'absent';
type Scenario = {
  id: number;
  courseId: number;
  title: string;
  type: 'quiz'|'unit'|'midterm'|'final'|'makeup';
  day: number;
  phase: Phase;
};

const scenarios: Scenario[] = [
  {id:101, courseId:1, title:'Python 文件与异常处理测验', type:'unit', day:18, phase:'draft'},
  {id:102, courseId:2, title:'数据结构期末综合考试', type:'final', day:21, phase:'scheduled'},
  {id:103, courseId:1, title:'Python 基础知识随堂测验', type:'quiz', day:-1, phase:'open'},
  {id:104, courseId:2, title:'数据结构阶段巩固测验', type:'unit', day:-1, phase:'resume'},
  {id:105, courseId:1, title:'Python 编程与应用测验', type:'unit', day:-2, phase:'marking'},
  {id:106, courseId:2, title:'数据结构综合能力测试', type:'midterm', day:-3, phase:'release'},
  {id:107, courseId:1, title:'Python 程序设计阶段考试', type:'midterm', day:-5, phase:'review'},
  {id:108, courseId:1, title:'Python 阶段限时测验', type:'quiz', day:-1, phase:'expired'},
  {id:109, courseId:2, title:'数据结构基础知识测验', type:'unit', day:-7, phase:'automatic'},
  {id:110, courseId:1, title:'Python 基础补考', type:'makeup', day:-8, phase:'terminated'},
  {id:111, courseId:2, title:'数据结构课程预备测验', type:'quiz', day:-10, phase:'absent'},
];

function createPaper(ctx: DemoContext, scenario: Scenario) {
  const {id,courseId,title,type,day,phase} = scenario;
  const db = getDb();
  const owner = db.select().from(course).where(eq(course.id,courseId)).get();
  if (!owner?.class_id || owner.teacher_id !== 1) throw Error('演示考试课程归属不完整');
  const bank = db.select().from(question).where(and(eq(question.course_id,courseId),
    eq(question.is_active,true),eq(question.locked,false))).orderBy(question.id).all();
  const long = type==='midterm' || type==='final';
  const plan = new Map([
    ['single_choice',long?ctx.int(16,26):ctx.int(5,15)], ['multiple_choice',long?9:4],
    ['judgment',long?9:4], ['fill_blank',long?10:4], ['short_answer',long?4:2], ['programming',long?2:1],
  ]);
  const questions = assemblePaper(bank,plan,ctx.random);
  const {scores,total} = allocateScores(questions);
  if (total!==100 || questions.some(q=>!(scores[q.id]>0))) throw Error('演示考试分值异常');
  const window = phase==='open' || phase==='resume' || phase==='expired';
  const status = window ? 'active' : phase==='draft'||phase==='scheduled' ? phase : 'closed';
  const start = window ? '08:00' : long ? '14:00' : '09:00';
  const end = window ? '23:59' : long ? '16:00' : '10:00';
  const published = phase==='review'||phase==='automatic'||phase==='terminated'||phase==='absent';
  const created_at = ctx.at(Math.min(-2,day-2),'10:00');
  const paper = db.insert(exam).values({
    id,title,course_id:courseId,teacher_id:owner.teacher_id,exam_type:type,status,created_at,
    time_mode:window?'window':'fixed',start_at:ctx.at(day,start),end_at:ctx.at(window?1:day,end),
    duration:long?120:60,randomized:phase!=='draft',grades_published:published,
    updated_at:status==='closed'?ctx.at(day+1,published?'12:00':'09:00'):created_at,
    question_ids:questions.map(q=>q.id),question_scores:scores,total_score:total,has_subjective:true,
    // 历史与断线恢复样本采用无需摄像头的考试配置，不伪造人脸核验结果。
    proctor_config:{...defaultProctorConfig(),allow_camera_skip:phase==='open'||phase==='scheduled',
      require_face:phase==='open'||phase==='scheduled'||phase==='draft'},
  }).returning().get();
  // 草稿不进入学生可见日程。
  if (status!=='draft') db.insert(examSchedule).values({
    course_id:courseId,class_id:owner.class_id,exam_name:title,exam_date:ctx.date(day),
    start_time:start,end_time:end,created_at,
    knowledge_scope:[...new Set(questions.map(q=>q.knowledge_point_id))],
  }).run();
  return {paper,questions,scores,created_at,classId:owner.class_id};
}

/** 只附加场景，保留基础库 1–8 号考试、原有考试名单与题库。 */
export function examStates(ctx: DemoContext): void {
  const db = getDb();
  for (const scenario of scenarios) {
    const {id,courseId,phase} = scenario;
    const {paper,questions,scores,created_at,classId} = createPaper(ctx,scenario);
    const students = db.select({id:user.id}).from(user)
      .where(inArray(user.id,courseStudentIds(courseId))).orderBy(user.id).all();
    if (!students.some(s=>s.id===3)) throw Error('演示学生不在考试课程名单中');
    for (const {id:student_id} of students) {
      const main = student_id===3;
      const absent = (phase==='absent' && main) || (student_id===11 && (paper.status==='closed' || phase==='resume'));
      const deferred = student_id===12 && (phase==='resume' || phase==='absent');
      const entry = db.insert(examEnroll).values({
        exam_id:id,student_id,class_id:classId,allow:!absent&&!deferred,
        enroll_status:absent?'absent':deferred?'deferred':'normal',created_at,
      }).returning().get();
      if (absent || deferred || phase==='draft' || phase==='scheduled' || phase==='open') continue;
      if (phase==='resume' || phase==='expired') {
        // 单场监考同时可见未入场、作答、过期、已交和缺考。
        if (!main && (phase==='expired'||student_id>6)) continue;
        const mode = phase==='expired'||student_id===4 ? 'expired' : student_id===6 ? 'manual' : 'resume';
        recordAttempt(ctx,paper,entry,questions,scores,mode);
      } else {
        const mode = main && phase==='automatic' ? 'exceed' : main && phase==='terminated' ? 'terminate' : 'manual';
        const review = phase==='marking' ? 'pending' : phase==='review' && main ? 'appeals' : 'ready';
        recordAttempt(ctx,paper,entry,questions,scores,mode,review);
      }
    }
  }
}
