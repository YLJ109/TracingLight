import { selectedCourseMember, courseStudentIds } from '@/lib/course-access';
import { randomInt } from 'node:crypto';
import { and, lte, desc, eq, gt, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, saveDb } from '@/storage/database/db';
import { attendanceSession as session, attendanceMember as member, course, user, notification, systemConfig, attendanceZone as zone, attendanceOverride as correction, auditLog } from '@/storage/database/shared/schema';
import type { ServerUser } from '@/lib/server-auth';
import { courseRoster } from './assignment-roster';

const id = z.number().int().positive().safe();
const location=z.object({lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180),accuracy:z.number().positive().max(100)});
function distance(a:{lat:number;lng:number},b:{lat:number;lng:number}) {
  const rad=Math.PI/180;
  const h=Math.sin((a.lat-b.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lng-b.lng)*rad/2)**2;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(h)));
}
export const action = z.discriminatedUnion('action', [
  z.object({ action:z.literal('start'), courseId:id, minutes:z.number().int().min(1).max(90), coded:z.boolean(),location:location.optional() }),
  z.object({action:z.literal('correct'),sessionId:id,studentId:id,
    status:z.enum(['present','leave','absent','original']),revision:z.number().int().nonnegative()}),
  z.object({ action:z.literal('end'), sessionId:id }),
  z.object({ action:z.literal('sign'), sessionId:id,location:location.optional(), code:z.string().max(6).optional() }),
]);
type Actor = Pick<ServerUser,'userId'|'role'>;
export class AttendanceError extends Error {
  constructor(message:string, readonly status=403) { super(message); }
}

const matches = and(eq(correction.session_id,member.session_id),eq(correction.student_id,member.student_id));
const fields = {signedAt:member.signed_at, correction:correction.status, revision:correction.changed_at};
function effective<T extends {signedAt:number|null; correction:string|null; revision:number|null}>(row:T) {
  const signedAt = row.correction === 'present' ? row.signedAt ?? row.revision :
    row.correction === 'leave' || row.correction === 'absent' ? null : row.signedAt;
  return {...row,originalAt:row.signedAt,signedAt,revision:row.revision ?? 0};
}

export function attendanceList(actor:Actor, courseId:number,page=1) {
  const db = getDb();
  const now = Date.now();
  if (actor.role === 'teacher') {
    const own = db.select().from(course).where(and(eq(course.id,courseId),eq(course.teacher_id,actor.userId))).get();
    if (!own?.class_id) throw new AttendanceError('无权管理该课程');
    const sessions = db.select().from(session).where(and(eq(session.course_id,courseId),
      eq(session.teacher_id,actor.userId),eq(session.class_id,own.class_id))).orderBy(desc(session.id)).limit(30).offset((page-1)*30).all();
    const locations=sessions.length ? db.select({id:zone.sessionId}).from(zone).where(inArray(zone.sessionId,sessions.map(s=>s.id))).all():[];
    const rows = sessions.length ? db.select({ sessionId:member.session_id, id:user.id, name:user.real_name,
      username:user.username, ...fields }).from(member).leftJoin(correction,matches).innerJoin(user,eq(member.student_id,user.id))
      .where(and(inArray(member.session_id,sessions.map(s=>s.id)),inArray(member.student_id,courseStudentIds(courseId))))
      .orderBy(user.id).all() : [];
    return { now, courseName:own.name, sessions:sessions.map(s=>({
      id:s.id,located:locations.some(z=>z.id===s.id), startedAt:s.started_at, endsAt:s.ends_at, coded:!!s.code, code:s.ends_at>now ? s.code : null,
      members:rows.filter(r=>r.sessionId===s.id).map(effective),
    })) };
  }
  if (actor.role !== 'student') throw new AttendanceError('仅限师生使用');
  const rows = db.select({ id:session.id, courseName:course.name, startedAt:session.started_at,
    endsAt:session.ends_at, zoneId:zone.sessionId, code:session.code, ...fields }).from(member).leftJoin(correction,matches)
    .innerJoin(session,eq(session.id,member.session_id)).leftJoin(zone,eq(zone.sessionId,session.id)).innerJoin(course,eq(course.id,session.course_id))
    .innerJoin(user,eq(user.id,member.student_id))
    .where(and(eq(member.student_id,actor.userId),eq(user.role,'student'),eq(user.is_active,true),selectedCourseMember(),eq(user.class_id,session.class_id),
      eq(course.class_id,session.class_id),eq(course.teacher_id,session.teacher_id),courseId ? eq(course.id,courseId) : undefined))
    .orderBy(desc(session.id)).limit(50).offset((page-1)*50).all();
  return { now, sessions:rows.map(({ code,zoneId,...rest })=>({...effective(rest),located:!!zoneId,coded:!!code})) };
}

export function changeAttendance(actor:Actor, input:z.infer<typeof action>) {
  const db = getDb();
  const outcome = db.transaction(tx=>{
    const now = Date.now();
    tx.delete(zone).where(inArray(zone.sessionId,tx.select({id:session.id}).from(session).where(lte(session.ends_at,now)))).run();
    if (input.action === 'start') {
      if (actor.role !== 'teacher') throw new AttendanceError('只能由任课教师发起');
      const own = tx.select().from(course).where(and(eq(course.id,input.courseId),eq(course.teacher_id,actor.userId))).get();
      if (!own?.class_id) throw new AttendanceError('课程不存在或未关联班级');
      if (tx.select().from(session).where(and(eq(session.course_id,own.id),eq(session.teacher_id,actor.userId),
        eq(session.class_id,own.class_id),gt(session.ends_at,now))).get()) throw new AttendanceError('本课程已有进行中的签到',409);
      const students = courseRoster(actor.userId,own.id);
      if (!students.length) throw new AttendanceError('当前班级没有在读学生',409);
      const created = tx.insert(session).values({ course_id:own.id, teacher_id:actor.userId, class_id:own.class_id,
        started_at:now, ends_at:now+input.minutes*60000, code:input.coded ? String(randomInt(100000,1000000)) : null
      }).returning().get();
      if (input.location) tx.insert(zone).values({sessionId:created.id,lat:input.location.lat,lng:input.location.lng}).run();
      const notify=tx.select().from(systemConfig).where(eq(systemConfig.key,'notify_attendance')).get()?.value!=='off';
      for (const student of students) {
        tx.insert(member).values({ session_id:created.id, student_id:student.id }).run();
        if (notify) tx.insert(notification).values({ user_id:student.id, type:'system', title:'课堂签到',
          content:own.name+' 已发起签到，限时 '+input.minutes+' 分钟',link:'/student/attendance' }).run();
      }
      return { id:created.id };
    }
    const row = tx.select({ s:session, c:course }).from(session).innerJoin(course,eq(course.id,session.course_id))
      .where(eq(session.id,input.sessionId)).get();
    if (!row || row.c.teacher_id!==row.s.teacher_id || row.c.class_id!==row.s.class_id) throw new AttendanceError('签到不可用');
    const { s } = row;
    if (input.action === 'correct') {
      if (actor.role !== 'teacher' || s.teacher_id !== actor.userId)
        throw new AttendanceError('无权修改签到');
      if (now < s.ends_at) throw new AttendanceError('结束签到后才能修改',409);
      const record = tx.select(fields).from(member).leftJoin(correction,matches)
        .where(and(eq(member.session_id,s.id),eq(member.student_id,input.studentId),
          inArray(member.student_id,courseStudentIds(s.course_id)))).get();
      if (!record) throw new AttendanceError('不在签到名单中');
      if ((record.correction ?? 'original') === input.status) return {id:s.id};
      if ((record.revision ?? 0) !== input.revision) throw new AttendanceError('记录已变化，请核对后重试',409);
      const values = {status:input.status,changed_at:Math.max(now,input.revision+1)};
      tx.insert(correction).values({...values,session_id:s.id,student_id:input.studentId})
        .onConflictDoUpdate({target:[correction.session_id,correction.student_id],set:values}).run();
      tx.insert(auditLog).values({operator_id:actor.userId,action:'attendance_correct',
        target_type:'attendance',target_id:s.id+'-'+input.studentId,
        detail:(record.correction ?? 'original')+' → '+input.status}).run();
      return {id:s.id};
    }
    if (input.action === 'end') {
      if (actor.role !== 'teacher' || s.teacher_id!==actor.userId) throw new AttendanceError('无权结束签到');
      tx.delete(zone).where(eq(zone.sessionId,s.id)).run();
      if (s.ends_at>now) tx.update(session).set({ends_at:now}).where(eq(session.id,s.id)).run();
      return { id:s.id };
    }
    if (actor.role!=='student') throw new AttendanceError('无权签到');
    const where = and(eq(member.session_id,s.id),eq(member.student_id,actor.userId));
    const record = tx.select().from(member)
      .where(and(where,inArray(member.student_id,courseStudentIds(s.course_id)))).get();
    if (!record) throw new AttendanceError('不在签到名单中');
    if (record.signed_at !== null) return { id:s.id, signedAt:record.signed_at };
    if (now>=s.ends_at) throw new AttendanceError('签到已结束',409);
    const center=tx.select().from(zone).where(eq(zone.sessionId,s.id)).get();
    if (center && (!input.location || distance(center,input.location)>200))
      throw new AttendanceError('请在课堂 200 米范围内授权定位后签到',403);
    if (record.failures>=5) throw new AttendanceError('本次签到码错误次数已达上限',429);
    if (s.code && s.code!==input.code) {
      tx.update(member).set({failures:record.failures+1}).where(where).run();
      return { failed:true };
    }
    tx.update(member).set({ signed_at:now }).where(where).run();
    return { id:s.id, signedAt:now };
  });
  saveDb();
  if ('failed' in outcome) throw new AttendanceError('签到码不正确',400);
  return outcome;
}
