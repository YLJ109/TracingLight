import { z } from 'zod';
import { and, eq, sql } from 'drizzle-orm';
import { getDb, saveDb } from '@/storage/database/db';
import { course, courseListing as listing, classInfo, user, assignment, auditLog } from '@/storage/database/shared/schema';

export function directory(teacherId?:number) {
  return getDb().select({
    id:course.id,name:course.name,description:course.description,semester:course.semester,
    teacher:user.real_name,className:classInfo.name,
    state:sql<string>`coalesce(${listing.state},'published')`,
    students:sql<number>`(select count(*) from user as u where u.class_id=${classInfo.id} and u.role='student' and u.is_active=1
      and (not exists (select 1 from course_roster_policy p where p.course_id=${course.id} and p.manual=1)
        or exists (select 1 from course_member m where m.course_id=${course.id} and m.student_id=u.id)))`,
    tasks:sql<number>`(select count(*) from ${assignment} as a where a.course_id=${course.id})`,
  }).from(course).leftJoin(listing,eq(listing.course_id,course.id))
    .leftJoin(user,eq(course.teacher_id,user.id))
    .leftJoin(classInfo,eq(classInfo.id,sql`coalesce(${course.class_id},${listing.class_id})`))
    .where(teacherId?eq(course.teacher_id,teacherId):undefined).all();
}

const id=z.number().int().positive().safe();
const fields={name:z.string().trim().min(1).max(100),description:z.string().trim().max(1000),semester:z.string().trim().max(40)};
export const courseChange=z.discriminatedUnion('action',[
  z.object({action:z.literal('create'),classId:id,teacherId:id,...fields}),
  z.object({action:z.literal('edit'),id,...fields}),
  z.object({action:z.literal('transition'),id,state:z.enum(['published','offline','archived']),previous:z.string()}),
]);
export class CourseConflict extends Error {}

export function changeCourse(operator:number,input:z.infer<typeof courseChange>) {
  const db=getDb();
  const result=db.transaction(tx=>{
    let target:number;
    if (input.action==='create') {
      if (!tx.select().from(user).where(and(eq(user.id,input.teacherId),eq(user.role,'teacher'),eq(user.is_active,true))).get()
        || !tx.select().from(classInfo).where(eq(classInfo.id,input.classId)).get()) throw new CourseConflict('教师或班级不可用');
      target=tx.insert(course).values({teacher_id:input.teacherId,name:input.name,semester:input.semester,
        description:input.description,class_id:null}).returning().get().id;
      tx.insert(listing).values({course_id:target,class_id:input.classId,state:'pending'}).run();
    } else {
      target=input.id;
      const existing=tx.select().from(course).where(eq(course.id,target)).get();
      if (!existing) throw new CourseConflict('课程不存在');
      if (input.action==='edit') {
        tx.update(course).set({name:input.name,semester:input.semester,description:input.description}).where(eq(course.id,target)).run();
      } else {
        const old=tx.select().from(listing).where(eq(listing.course_id,target)).get();
        const current=old?.state??'published';
        const classId=existing.class_id??old?.class_id;
        if (!classId || current!==input.previous || current===input.state ||
            (input.state==='offline' && current!=='published')) throw new CourseConflict('请刷新后核对班级及状态');
        tx.insert(listing).values({course_id:target,class_id:classId,state:input.state})
          .onConflictDoUpdate({target:listing.course_id,set:{state:input.state}}).run();
        if (!existing.class_id && input.state==='published')
          tx.update(course).set({class_id:classId}).where(eq(course.id,target)).run();
      }
    }
    tx.insert(auditLog).values({operator_id:operator,action:'course_'+input.action,target_type:'course',
      target_id:String(target),detail:input.action==='transition'?input.state:input.name}).run();
    return target;
  });
  saveDb();
  return result;
}
