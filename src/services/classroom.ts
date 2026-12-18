import { studentCourseIds, courseStudentIds, selectedCourseMember } from '@/lib/course-access';
import { randomInt } from 'node:crypto';
import { and, sql, desc, eq, inArray, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, saveDb } from '@/storage/database/db';
import { classroomActivity as activity, classroomParticipant as participant, notification, systemConfig, user, course, pointsLedger, groupFile } from '@/storage/database/shared/schema';
import { courseRoster } from './assignment-roster';
import { awardPointsTx, spendPointsTx } from './points.service';
import { validSurvey, validResponses, labels, type Activity } from '@/lib/classroom';
import type { ServerUser } from '@/lib/server-auth';

const id = z.number().int().positive().safe();
const options = z.array(z.string().trim().min(1).max(100)).min(2).max(6)
  .refine(values=>new Set(values).size===values.length);
export const command = z.discriminatedUnion('action',[
  z.object({action:z.literal('create'),courseId:id,title:z.string().trim().min(1).max(180),
    kind:z.enum(['draw','buzz','quiz','poll','group','survey']),minutes:z.number().int().min(1).max(90),
    survey:z.array(z.string().max(500)).max(10).optional(),options:options.optional(),answer:z.number().int().min(0).optional(),teams:z.number().int().min(2).max(12).optional()}),
  z.object({action:z.literal('respond'),id,value:z.string().trim().min(1).max(800),
    file:z.object({filename:z.string().trim().max(120).regex(/^[^\\/\x00-\x1f]+\.(pdf|png|jpg|jpeg|txt)$/i),
      payload:z.string().min(4).max(1398104).regex(/^[a-zA-Z0-9+/]+={0,2}$/)}).optional()}),
  z.object({action:z.literal('award'),id,studentId:id,amount:z.number().int().min(1).max(10).default(1)}),
  z.object({action:z.literal('revoke'),id,studentId:id}),
  z.object({action:z.literal('end'),id}),
  z.object({action:z.literal('publish'),id}),
]);
export class ClassroomError extends Error {
  constructor(reason:string,readonly status=403){super(reason);}
}

export function listActivities(actor:ServerUser, courseId:number,page=1) {
  const db=getDb();
  const teacher=actor.role==='teacher';
  const now=Date.now();
  if (!teacher && actor.role!=='student') throw new ClassroomError('仅限师生使用');
  if (teacher && !db.select().from(course).where(and(eq(course.id,courseId),eq(course.teacher_id,actor.userId))).get())
    throw new ClassroomError('无权查看此课程');
  const enrolled=db.select({id:participant.activityId}).from(participant)
    .innerJoin(user,eq(user.id,participant.studentId)).where(and(eq(user.id,actor.userId),eq(user.is_active,true)));
  const rows=db.select({a:activity,courseName:course.name}).from(activity)
    .innerJoin(course,and(eq(activity.courseId,course.id),eq(activity.teacherId,course.teacher_id),eq(activity.classId,course.class_id)))
    .where(teacher ? and(eq(activity.courseId,courseId),eq(activity.teacherId,actor.userId))
      : and(courseId ? eq(activity.courseId,courseId) : undefined,eq(activity.classId,actor.classId ?? -1),inArray(activity.id,enrolled),inArray(activity.courseId,studentCourseIds(actor.userId))))
    .orderBy(desc(activity.id)).limit(40).offset((page-1)*40).all();
  const people=rows.length ? db.select({studentId:participant.studentId,name:user.real_name,activityId:participant.activityId,
    response:participant.response,team:participant.team,points:participant.points,
    revoked:sql<number>`exists(select 1 from ${pointsLedger} pl where pl.idempotency_key='classroom:revoke:' || ${participant.activityId} || ':' || ${participant.studentId})`})
    .from(participant).innerJoin(user,eq(participant.studentId,user.id))
    .innerJoin(activity,eq(activity.id,participant.activityId))
    .innerJoin(course,and(eq(course.id,activity.courseId),eq(course.class_id,user.class_id)))
    .where(and(inArray(participant.activityId,rows.map(r=>r.a.id)),
      eq(user.is_active,true),eq(user.role,'student'),selectedCourseMember())).all() : [];
  const files=rows.length?db.select({activityId:groupFile.activityId,team:groupFile.team,filename:groupFile.filename})
    .from(groupFile).where(inArray(groupFile.activityId,rows.map(r=>r.a.id))).all():[];
  const activities:Activity[]=rows.map(({a,courseName})=>{
    const roster=people.filter(m=>m.activityId===a.id);
    const self=roster.find(m=>m.studentId===actor.userId);
    const teammates=a.kind==='group' ? roster.filter(m=>m!==self && m.team===self?.team)
      .map(m=>({...m,points:0,revoked:0,response:null})) : [];
    const members=teacher ? roster : self ? [self,...teammates] : [];
    return {files:files.filter(f=>f.activityId===a.id && (teacher||self?.team===f.team)),id:a.id,kind:a.kind,title:a.title,courseName,started:a.started,end:a.end,options:a.options,
      published:a.published,answer:teacher || a.published ? a.answer : null,members};
  });
  return {now,activities};
}

export function runActivity(actor:ServerUser, data:z.infer<typeof command>) {
  const db=getDb();
  const result=db.transaction(tx=>{
    const now=Date.now();
    if (data.action==='create') {
      if (actor.role!=='teacher') throw new ClassroomError('仅任课教师可发起活动');
      const c=tx.select().from(course).where(and(eq(course.id,data.courseId),eq(course.teacher_id,actor.userId))).get();
      if (!c?.class_id) throw new ClassroomError('课程不可用');
      if (tx.select().from(activity).where(and(eq(activity.courseId,c.id),eq(activity.teacherId,actor.userId),
        eq(activity.classId,c.class_id),gt(activity.end,now))).get()) throw new ClassroomError('请先结束当前互动',409);
      const roster=courseRoster(actor.userId,c.id);
      if (!roster.length) throw new ClassroomError('暂无可参与学生',409);
      if (data.kind==='survey' && !validSurvey(data.survey??[])) throw new ClassroomError('请核对问卷题目和选项',400);
      const choice=data.kind==='quiz'||data.kind==='poll';
      if (choice && !data.options) throw new ClassroomError('请填写选项',400);
      if (data.kind==='quiz' && (data.answer===undefined || data.answer>=(data.options?.length ?? 0)))
        throw new ClassroomError('请指定正确答案',400);
      if (data.kind==='group' && (!data.teams || data.teams>roster.length)) throw new ClassroomError('分组数不能超过学生人数',400);
      for(let i=roster.length-1;i>0;i--){
        const j=randomInt(i+1);
        [roster[i],roster[j]]=[roster[j],roster[i]];
      }
      const {id}=tx.insert(activity).values({courseId:c.id,teacherId:actor.userId,classId:c.class_id,
        title:data.title,kind:data.kind,options:data.kind==='survey'?data.survey!:choice?data.options!:[],answer:data.kind==='quiz'?data.answer:null,
        started:now,end:data.kind==='draw'?now:now+data.minutes*60000}).returning().get();
      const notify=tx.select().from(systemConfig).where(eq(systemConfig.key,'notify_classroom')).get()?.value!=='off';
      roster.forEach((student,index)=>{
        const picked=data.kind==='draw' && index===0;
        tx.insert(participant).values({activityId:id,studentId:student.id,
          team:data.kind==='group'?index%data.teams!+1:null,response:picked?'已选中':null}).run();
        if (notify && (data.kind!=='draw'||picked)) tx.insert(notification).values({user_id:student.id,type:'system',
          title:c.name+' · '+labels[data.kind],content:data.title,link:'/student/attendance?tab=live'}).run();
      });
      return {id};
    }
    const a=tx.select({a:activity}).from(activity).innerJoin(course,and(eq(activity.courseId,course.id),
      eq(activity.teacherId,course.teacher_id),eq(activity.classId,course.class_id))).where(eq(activity.id,data.id)).get()?.a;
    if (!a) throw new ClassroomError('活动不存在',404);
    const where=and(eq(participant.activityId,a.id),inArray(participant.studentId,courseStudentIds(a.courseId)));
    if (data.action==='respond') {
      if (actor.role!=='student'||actor.classId!==a.classId) throw new ClassroomError('无权参与');
      const me=tx.select().from(participant).where(and(where,eq(participant.studentId,actor.userId))).get();
      if (!me) throw new ClassroomError('不在名单中');
      if (now>=a.end || a.kind==='draw') throw new ClassroomError('活动已结束',409);
      if (me.response!==null) throw new ClassroomError('已提交，请勿重复操作',409);
      if (a.kind==='survey' && !validResponses(a.options,data.value)) throw new ClassroomError('请按要求完成每道题',400);
      if ((a.kind==='poll'||a.kind==='quiz') && !a.options.some((_,i)=>String(i)===data.value))
        throw new ClassroomError('选项无效',400);
      if (data.file) {
        const bytes=Buffer.from(data.file.payload,'base64');
        if (a.kind!=='group'||!me.team||bytes.length>1048576||bytes.toString('base64')!==data.file.payload)
          throw new ClassroomError('请提交不超过 1 MiB 的小组附件',400);
        tx.insert(groupFile).values({activityId:a.id,team:me.team,...data.file}).run();
      }
      if (a.kind==='buzz') tx.update(activity).set({end:now}).where(eq(activity.id,a.id)).run();
      const scope=a.kind==='group' ? eq(participant.team,me.team!) : eq(participant.studentId,actor.userId);
      tx.update(participant).set({response:a.kind==='buzz'?'抢答成功':data.value})
        .where(and(where,scope,isNull(participant.response))).run();
    } else {
      if (actor.role!=='teacher'||actor.userId!==a.teacherId) throw new ClassroomError('无权管理活动');
      if (data.action==='award'||data.action==='revoke') {
        const target=and(where,eq(participant.studentId,data.studentId));
        const row=tx.select().from(participant).where(target).get();
        if (!row?.response) throw new ClassroomError('该学生尚未参与',409);
        if (data.action==='revoke') {
          if (!row.points) return {id:a.id};
          const result=spendPointsTx(tx,{user_id:data.studentId,amount:row.points,biz_type:'teacher_grant',
            idempotency_key:'classroom:revoke:'+a.id+':'+data.studentId,biz_ref:String(a.id),
            operator_id:actor.userId,remark:'撤回课堂奖励'},'reverseGrant');
          if (!result.ok) throw new ClassroomError('余额不足，无法撤回奖励',409);
          tx.update(participant).set({points:0}).where(target).run();
        } else if (!row.points) {
          const award=awardPointsTx(tx,{user_id:data.studentId,amount:data.amount,biz_type:'teacher_grant',
            idempotency_key:'classroom:'+a.id+':'+data.studentId,biz_ref:String(a.id),operator_id:actor.userId,remark:labels[a.kind]});
          if (!award.ok) throw new ClassroomError('积分发放失败',409);
          if (award.duplicate || !award.amount) throw new ClassroomError('本次奖励已撤回，不可重复发放',409);
          tx.update(participant).set({points:award.amount}).where(target).run();
        }
      } else if (data.action==='publish') {
        if (a.kind!=='quiz'||a.end>now) throw new ClassroomError('测验结束后才能公布答案',409);
        tx.update(activity).set({published:true}).where(eq(activity.id,a.id)).run();
      } else if (a.end>now) tx.update(activity).set({end:now}).where(eq(activity.id,a.id)).run();
    }
    return {id:a.id};
  });
  saveDb();
  return result;
}

export function getGroupFile(actor:ServerUser,id:number,team:number) {
  const db=getDb();
  const row=db.select({teacherId:activity.teacherId,classId:activity.classId}).from(activity)
    .innerJoin(course,and(eq(course.id,activity.courseId),eq(course.class_id,activity.classId),eq(course.teacher_id,activity.teacherId)))
    .where(and(eq(activity.id,id),actor.role==='student'?inArray(activity.courseId,studentCourseIds(actor.userId)):undefined,eq(activity.kind,'group'))).get();
  if(!row) throw new ClassroomError('活动不可用',404);
  const own=actor.role==='teacher' && row.teacherId===actor.userId;
  const member=actor.role==='student' && actor.classId===row.classId && db.select().from(participant)
    .where(and(eq(participant.activityId,id),eq(participant.studentId,actor.userId),eq(participant.team,team))).get();
  if(!own&&!member) throw new ClassroomError('无权下载附件');
  const file=db.select().from(groupFile).where(and(eq(groupFile.activityId,id),eq(groupFile.team,team))).get();
  if(!file) throw new ClassroomError('附件不存在',404);
  return file;
}
