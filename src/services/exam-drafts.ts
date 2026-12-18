import { z } from 'zod';
import { and, eq, inArray } from 'drizzle-orm';
import { getDb, saveDb } from '@/storage/database/db';
import { course, exam, examEnroll, user, question, notification } from '@/storage/database/shared/schema';
import { hasCustomRoster, courseStudentIds } from '@/lib/course-access';
import { isObj, normalizeScores, defaultProctorConfig } from '@/lib/exam-core';
import { groupQuestionsBySection } from '@/lib/question-order';

const id=z.number().int().positive();
const date=z.string().refine(v=>Number.isFinite(Date.parse(v)));
const draft=z.object({
  title:z.string().trim().min(1).max(200), description:z.string().max(5000).nullish(),
  course_id:id, class_ids:z.array(id).min(1),
  exam_type:z.enum(['quiz','unit','midterm','final','makeup']).default('unit'),
  time_mode:z.enum(['fixed','window']).default('fixed'),
  start_at:date, end_at:date.nullish(),duration:z.number().int().positive().default(60),
  question_ids:z.array(id).min(1).max(100), randomized:z.boolean().default(true),
  proctor_config:z.object({
    require_face:z.boolean(),allow_camera_skip:z.boolean(),face_strategy:z.enum(['once','continuous']),fullscreen_locked:z.boolean(),
    max_fullscreen_exits:z.number().int().min(0).max(99).nullable(),capture_enabled:z.boolean(),
    max_switch:z.number().int().nonnegative(),disable_copy:z.boolean(),disable_paste:z.boolean(),
    disable_devtools:z.boolean(),disable_zoom:z.boolean(),watermark:z.boolean(),
    heartbeat_seconds:z.number().int().positive(),warn_first:z.boolean(),
  }).partial().nullish(),
});

export class DraftError extends Error {
  constructor(message:string,readonly status=400){super(message);}
}

// The course opt-in list limits this paper to the course class. Otherwise teachers
// may still schedule one exam for multiple classes that they teach.
function examStudents(teacherId:number,courseId:number,classIds:number[]) {
  const db=getDb();
  const courses=db.select({id:course.id,classId:course.class_id}).from(course).where(eq(course.teacher_id,teacherId)).all();
  const current=courses.find(c=>c.id===courseId);
  if(!current || classIds.some(id=>!courses.some(c=>c.classId===id)))
    throw new DraftError('请核对授课课程和班级',403);
  const custom=hasCustomRoster(courseId);
  if(custom && classIds.some(id=>id!==current.classId))
    throw new DraftError('本课程使用独立选课名单，仅可选择课程所属班级',403);
  const students=db.select({id:user.id,class_id:user.class_id}).from(user)
    .where(and(eq(user.role,'student'),eq(user.is_active,true),inArray(user.class_id,classIds),
      custom?inArray(user.id,courseStudentIds(courseId)):undefined)).all();
  if(!students.length)throw new DraftError(custom?'选课名单中没有在读学生':'报考班级中没有在读学生');
  return students;
}

export function publishExam(teacherId:number,examId:number) {
  const db=getDb();
  const status=db.transaction(tx=>{
    const paper=tx.select().from(exam).where(and(eq(exam.id,examId),eq(exam.teacher_id,teacherId))).get();
    if(!paper || paper.status!=='draft')throw new DraftError('仅草稿可发布',409);
    const questionIds=paper.question_ids as number[];
    if(!questionIds.length || tx.select({id:question.id}).from(question)
      .where(and(inArray(question.id,questionIds),eq(question.course_id,paper.course_id),
        eq(question.is_active,true),eq(question.locked,false))).all().length!==questionIds.length)
      throw new DraftError('试题已调整，请重新核对后组卷',409);
    const roster=tx.select().from(examEnroll).where(eq(examEnroll.exam_id,examId)).all();
    const ids=[...new Set(roster.map(row=>row.class_id).filter((id):id is number=>id!==null))];
    if(!ids.length || roster.some(row=>!row.class_id))throw new DraftError('请核对考试班级和考生名单');
    const students=examStudents(teacherId,paper.course_id,ids);
    const valid=new Map(students.map(s=>[s.id,s.class_id]));
    const existing=new Set(roster.map(s=>s.student_id));
    for(const old of roster) {
      const classId=valid.get(old.student_id);
      if(!classId)tx.delete(examEnroll).where(eq(examEnroll.id,old.id)).run();
      else if(classId!==old.class_id)tx.update(examEnroll).set({class_id:classId}).where(eq(examEnroll.id,old.id)).run();
    }
    for(const student of students) {
      if(!existing.has(student.id)) tx.insert(examEnroll).values({exam_id:examId,student_id:student.id,class_id:student.class_id}).run();
    }
    const next=Date.now()>=Date.parse(paper.start_at)?'active':'scheduled';
    tx.update(exam).set({status:next,updated_at:new Date().toISOString()}).where(eq(exam.id,examId)).run();
    for(const student of students) tx.insert(notification).values({
      user_id:student.id,type:'exam',title:paper.title+' 已发布',content:'《'+paper.title+'》开考时间：'+paper.start_at+'，请准时参考。',
      link:'/student/exams',
    }).run();
    return next;
  });
  saveDb();
  return status;
}

export async function saveExamDraft(teacherId:number,input:unknown,examId?:number) {
  if(!input || typeof input!=='object'||Array.isArray(input))throw new DraftError('参数错误');
  const db=getDb();
  const existing=examId==null?undefined:db.select().from(exam).where(eq(exam.id,examId)).get();
  if(examId!=null && !existing)throw new DraftError('考试不存在',404);
  if(existing && existing.teacher_id!==teacherId)throw new DraftError('无权限',403);
  if(existing && existing.status!=='draft')throw new DraftError('仅草稿可以编辑',409);
  const previousClasses=existing?db.select({id:examEnroll.class_id}).from(examEnroll)
    .where(eq(examEnroll.exam_id,existing.id)).all().map(row=>row.id):[];
  const parsed=draft.safeParse({...existing,class_ids:[...new Set(previousClasses)],...input});
  if(!parsed.success)throw new DraftError('请核对考试名称、时间、班级和题目，试卷最多 100 题');
  const {class_ids,question_ids,proctor_config,...info}=parsed.data;
  if((info.time_mode==='window'&&!info.end_at)||(info.end_at&&Date.parse(info.end_at)<=Date.parse(info.start_at)))
    throw new DraftError('截止时间必须晚于开考时间');
  const students=examStudents(teacherId,info.course_id,class_ids);
  const questions=db.select({id:question.id,question_type:question.question_type,difficulty:question.difficulty})
    .from(question).where(and(inArray(question.id,question_ids),eq(question.course_id,info.course_id),
      eq(question.is_active,true),eq(question.locked,false))).all();
  if(questions.length!==question_ids.length)throw new DraftError('题目重复、失效或不属于本课程');
  const byId=new Map(questions.map(q=>[q.id,q]));
  const ordered=groupQuestionsBySection(question_ids.map(id=>byId.get(id)!)).flatMap(s=>s.items);
  const scores=normalizeScores(ordered);

  const now=new Date().toISOString();
  const values={...info,teacher_id:teacherId,question_ids:ordered.map(q=>q.id),question_scores:scores,
    total_score:100,has_subjective:ordered.some(q=>!isObj(q.question_type)),
    auto_submit:true,allow_resubmit:false,publish_mode:'manual',publish_at:null,
    proctor_config:{...defaultProctorConfig(),...proctor_config},updated_at:now};
  const saved=db.transaction(tx=>{
    const result=existing
      ?tx.update(exam).set(values).where(and(eq(exam.id,existing.id),eq(exam.teacher_id,teacherId),eq(exam.status,'draft'))).returning().get()
      :tx.insert(exam).values({...values,status:'draft',created_at:now}).returning().get();
    if(!result)throw new DraftError('草稿状态已变化，请刷新后核对',409);
    if(existing)tx.delete(examEnroll).where(eq(examEnroll.exam_id,result.id)).run();
    for(const student of students)tx.insert(examEnroll).values({exam_id:result.id,student_id:student.id,class_id:student.class_id}).run();
    return result;
  });
  saveDb();
  return saved;
}
