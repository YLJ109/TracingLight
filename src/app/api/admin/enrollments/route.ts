import { NextRequest, NextResponse } from 'next/server';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { getDb, saveDb } from '@/storage/database/db';
import { course, user, courseListing, courseMember, courseRosterPolicy, auditLog } from '@/storage/database/shared/schema';

function roster(id:number) {
  const db=getDb();
  const [row]=db.select({
    group:sql<number|null>`coalesce(${course.class_id},${courseListing.class_id})`,
    manual:courseRosterPolicy.manual,version:courseRosterPolicy.version,
  }).from(course).leftJoin(courseListing,eq(courseListing.course_id,course.id))
    .leftJoin(courseRosterPolicy,eq(courseRosterPolicy.course_id,course.id)).where(eq(course.id,id)).all();
  if (!row?.group) return;
  const people=db.select({id:user.id,name:user.real_name,account:user.username,selected:courseMember.student_id})
    .from(user).leftJoin(courseMember,and(eq(courseMember.student_id,user.id),eq(courseMember.course_id,id)))
    .where(and(eq(user.role,'student'),eq(user.is_active,true),eq(user.class_id,row.group))).orderBy(user.id).all();
  return {manual:Boolean(row.manual),version:row.version??0,people};
}

const failure=(error:string,status:number)=>NextResponse.json({error},{status});
export async function GET(req:NextRequest) {
  const auth=await requireAuthWithStatus(req,'admin');
  if (!auth.user) return failure('仅管理员可读取名单',auth.status);
  const id=Number(req.nextUrl.searchParams.get('course'));
  const state=Number.isSafeInteger(id)&&id>0 && roster(id);
  return state ? NextResponse.json(state,{headers:{'Cache-Control':'private, no-store'}}) : failure('课程或班级不可用',404);
}

const input=z.object({course:z.number().int().positive().safe(),version:z.number().int().nonnegative().safe(),
  manual:z.boolean(),ids:z.array(z.number().int().positive().safe()).max(5000)});
export async function POST(req:NextRequest) {
  const {user:admin,status}=await requireAuthWithStatus(req,'admin');
  if (!admin) return failure('仅管理员可调整名单',status);
  const parsed=input.safeParse(await req.json().catch(()=>null));
  if (!parsed.success) return failure('请核对课程和学生名单',400);
  const {course:id,version,manual,ids}=parsed.data;
  const current=roster(id);
  if (!current || current.version!==version) return failure('名单已变化，请刷新后重试',409);
  const eligible=new Set(current.people.map(p=>p.id));
  if ((!manual && ids.length) || new Set(ids).size!==ids.length || ids.some(i=>!eligible.has(i)))
    return failure('存在重复、停用或其他班级的账号',400);
  const db=getDb();
  db.transaction(tx=>{
    tx.insert(courseRosterPolicy).values({course_id:id,manual,version:version+1})
      .onConflictDoUpdate({target:courseRosterPolicy.course_id,set:{manual,version:version+1}}).run();
    tx.delete(courseMember).where(eq(courseMember.course_id,id)).run();
    for (let i=0;i<ids.length;i+=250)
      tx.insert(courseMember).values(ids.slice(i,i+250).map(student_id=>({course_id:id,student_id}))).run();
    tx.insert(auditLog).values({operator_id:admin.userId,operator_name:admin.username,action:'course_roster',
      target_type:'course',target_id:String(id),detail:JSON.stringify({manual,version:version+1,count:manual?ids.length:eligible.size})}).run();
  });
  saveDb();
  return NextResponse.json({success:true,version:version+1});
}
