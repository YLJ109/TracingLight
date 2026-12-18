import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, saveDb } from '@/storage/database/db';
import { assignment, auditLog, course, courseListing, classInfo, answer, notification, question, knowledgePoint } from '@/storage/database/shared/schema';
import { courseRoster } from './assignment-roster';
import type { ServerUser } from '@/lib/server-auth';

const id = z.number().int().positive().safe();
const title = z.string().trim().min(1).max(150);
export const operation = z.discriminatedUnion('action', [
  z.object({ action:z.literal('remind') }).strict(),
  z.object({ action:z.literal('copy'), target:id, title, requestId:z.string().uuid(),
    mapping:z.record(z.string().regex(/^[1-9]\d*$/), id) }).strict(),
  z.object({ action:z.literal('publish'), title, start:z.string().datetime(), end:z.string().datetime() }).strict(),
]);
type Actor = Pick<ServerUser,'userId'|'username'>;
type Work = typeof assignment.$inferSelect;
type Session = Pick<ReturnType<typeof getDb>, 'select'|'insert'|'update'>;
export class AssignmentIssue extends Error {
  constructor(message:string, readonly status = 409) { super(message); }
}

function owned(db:Session, teacher:number, assignmentId:number) {
  const row = db.select({ work:assignment }).from(assignment)
    .innerJoin(course,eq(course.id,assignment.course_id))
    .where(and(eq(assignment.id,assignmentId),eq(assignment.teacher_id,teacher),eq(course.teacher_id,teacher))).get();
  if (!row) throw new AssignmentIssue('作业不存在或不在您的授课范围内',403);
  return row.work;
}

function courses(db:Session, teacher:number) {
  return db.select({id:course.id,name:course.name,className:classInfo.name}).from(course)
    .innerJoin(classInfo,eq(classInfo.id,course.class_id))
    .leftJoin(courseListing,eq(courseListing.course_id,course.id))
    .where(and(eq(course.teacher_id,teacher),sql`coalesce(${courseListing.state},'published')='published'`))
    .orderBy(course.id).all();
}

function paper(db:Session, work:Work) {
  const ids = work.question_ids;
  if (!Array.isArray(ids) || !ids.length || !ids.every(Number.isSafeInteger) || new Set(ids).size!==ids.length)
    throw new AssignmentIssue('请先核对作业题目');
  const rows = db.select({q:question, name:knowledgePoint.name}).from(question)
    .innerJoin(knowledgePoint,eq(knowledgePoint.id,question.knowledge_point_id))
    .where(and(inArray(question.id,ids),eq(question.course_id,work.course_id),
      eq(knowledgePoint.course_id,work.course_id),eq(question.is_active,true),eq(question.locked,false))).all();
  if (ids.length!==rows.length) throw new AssignmentIssue('存在跨课程、已停用或锁定的题目，请先核对题库');
  const indexed = new Map(rows.map(r=>[r.q.id,r]));
  return ids.map(i=>indexed.get(i)!);
}

const reminder = '作业催交';
function recipients(db:Session, work:Work) {
  const now = Date.now();
  if (work.status!=='published' || work.grades_published ||
      !(Date.parse(work.start_time)<=now && Date.parse(work.end_time)>now))
    throw new AssignmentIssue('只能提醒进行中且成绩未公布的作业');
  const members = courseRoster(work.teacher_id,work.course_id);
  const submitted = new Set(db.select({id:answer.student_id}).from(answer)
    .where(and(eq(answer.assignment_id,work.id),eq(answer.is_submitted,true))).all().map(r=>r.id));
  const link = '/student/assignments/'+work.id;
  const sent = new Set(db.select({id:notification.user_id}).from(notification)
    .where(and(eq(notification.link,link),eq(notification.title,reminder),
      sql`${notification.created_at} >= datetime('now','-1 day')`)).all().map(r=>r.id));
  const pending = members.filter(m=>!submitted.has(m.id));
  return { link, pending:pending.length, targets:pending.filter(m=>!sent.has(m.id)) };
}

export function previewOperations(teacher:number, assignmentId:number, mode:'copy'|'remind') {
  const db = getDb();
  const work = owned(db,teacher,assignmentId);
  if (mode==='remind') {
    const {pending,targets} = recipients(db,work);
    return {pending,count:targets.length};
  }
  const source = new Map(paper(db,work).map(({q,name})=>[q.knowledge_point_id,name]));
  const options = courses(db,teacher);
  const points = db.select({id:knowledgePoint.id,courseId:knowledgePoint.course_id,name:knowledgePoint.name})
    .from(knowledgePoint).where(inArray(knowledgePoint.course_id,options.map(o=>o.id))).all();
  return {options,points,source:Array.from(source,([id,name])=>({id,name}))};
}

export function runOperation(actor:Actor, assignmentId:number, input:z.infer<typeof operation>) {
  const result = getDb().transaction(tx=>{
    const work = owned(tx,actor.userId,assignmentId);
    const audit = {operator_id:actor.userId,operator_name:actor.username,target_type:'assignment',
      target_id:String(work.id),action:'assignment_'+input.action};
    if (input.action==='remind') {
      const {pending,targets,link} = recipients(tx,work);
      if (!pending) throw new AssignmentIssue('当前没有可催交的学生');
      for (const target of targets) tx.insert(notification).values({
        user_id:target.id,type:'assignment',title:reminder,link,
        content:'「'+work.title+'」尚未提交，请在截止前完成。',
      }).run();
      if (targets.length) tx.insert(auditLog).values({...audit,detail:'站内提醒 '+targets.length+' 人'}).run();
      return {count:targets.length};
    }
    const destination = input.action==='copy' ? input.target : work.course_id;
    const target = courses(tx,actor.userId).find(c=>c.id===destination);
    if (!target) throw new AssignmentIssue('请选择本人已上架且关联班级的课程',403);
    if (input.action==='publish') {
      if (work.status!=='draft' || work.grades_published) throw new AssignmentIssue('作业状态已变更，请刷新后核对');
      if (Date.parse(input.end)<=Math.max(Date.parse(input.start),Date.now())) throw new AssignmentIssue('截止时间需晚于当前时间和开始时间',400);
      paper(tx,work);
      tx.update(assignment).set({title:input.title,start_time:input.start,end_time:input.end,status:'published'})
        .where(and(eq(assignment.id,work.id),eq(assignment.status,'draft'))).run();
      const members = courseRoster(actor.userId,work.course_id);
      for (const member of members) tx.insert(notification).values({
        user_id:member.id,type:'assignment',title:'新作业发布',link:'/student/assignments/'+work.id,
        content:'老师在《'+target.name+'》发布了作业「'+input.title+'」',
      }).run();
      tx.insert(auditLog).values({...audit,detail:'发布草稿，通知 '+members.length+' 人'}).run();
      return {id:work.id};
    }
    const detail = '源作业 '+work.id+'，目标课程 '+target.id+'，请求 '+input.requestId;
    const previous = tx.select({id:auditLog.target_id}).from(auditLog).where(and(
      eq(auditLog.operator_id,actor.userId),eq(auditLog.action,audit.action),eq(auditLog.detail,detail))).get();
    if (previous) return {id:Number(previous.id)};
    const rows = paper(tx,work);
    const allowed = new Set(tx.select({id:knowledgePoint.id}).from(knowledgePoint)
      .where(eq(knowledgePoint.course_id,target.id)).all().map(k=>k.id));
    const scores:Record<string,number> = {};
    const originalScores = work.question_scores as Record<string,number> | null;
    const ids = rows.map(({q})=>{
      let id = q.id;
      if (target.id!==work.course_id) {
        const mapped = input.mapping[q.knowledge_point_id];
        if (!allowed.has(mapped)) throw new AssignmentIssue('请为每个原知识点选择目标课程的知识点',400);
        id = tx.insert(question).values({
          course_id:target.id,knowledge_point_id:mapped,question_type:q.question_type,difficulty:q.difficulty,
          content:q.content,options:q.options,answer:q.answer,analysis:q.analysis,default_score:q.default_score,
          source:q.source,min_chars:q.min_chars,max_chars:q.max_chars,min_select:q.min_select,max_select:q.max_select,
        }).returning({id:question.id}).get().id;
      }
      if (originalScores?.[q.id]!=null) scores[id] = originalScores[q.id];
      return id;
    });
    const draft = tx.insert(assignment).values({
      course_id:target.id,teacher_id:actor.userId,title:input.title,description:work.description,
      question_ids:ids,question_scores:originalScores ? scores : null,total_score:work.total_score,
      start_time:work.start_time,end_time:work.end_time,status:'draft',grades_published:false,
      monitor_config:work.monitor_config,peer_review:work.peer_review,review_mode:work.review_mode,
      has_subjective:work.has_subjective,allow_resubmit:false,
    }).returning({id:assignment.id}).get();
    tx.insert(auditLog).values({...audit,target_id:String(draft.id),detail}).run();
    return draft;
  });
  saveDb();
  return result;
}
