import { NextRequest, NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessCourse } from '@/lib/course-access';
import { requireAuth } from '@/lib/server-auth';
import { getDb, saveDb } from '@/storage/database/db';
import { classSchedule, course } from '@/storage/database/shared/schema';
import { listSemesters } from '@/services/semesters';
import { scheduleRows } from '@/services/course-timetable';
import { day, occurs, recurrence, weekday, type Slot } from '@/lib/timetable';

type Context={params:Promise<{id:string}>};
const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const editor=z.object({
  id:z.number().int().positive().optional(),
  day_of_week:z.number().int().min(1).max(7),
  start_time:z.string().regex(clock),end_time:z.string().regex(clock),
  location:z.string().trim().max(80),
  frequency:z.enum(['every','odd','even','once']).optional(),
  from:z.iso.date().optional(),until:z.iso.date().optional(),
}).strict().refine(value=>value.start_time<value.end_time&&(!value.from||!value.until||value.from<=value.until));

async function scope(request: NextRequest, context: Context) {
  const viewer=await requireAuth(request);
  const id=Number((await context.params).id);
  if (!viewer || !Number.isSafeInteger(id) || id<1 || !['student','teacher'].includes(viewer.role)|| !await canAccessCourse(viewer,id)) return null;
  const row=getDb().select({id:course.id,name:course.name,classId:course.class_id,semester:course.semester})
    .from(course).where(eq(course.id,id)).get();
  return row?.classId?{id,name:row.name,classId:row.classId,semester:row.semester,editable:viewer.role==='teacher'}:null;
}

export async function GET(request: NextRequest, context: Context) {
  const selected=await scope(request,context);
  if (!selected) return NextResponse.json({error:'课表不可用'}, {status:404});
  const rows=scheduleRows(undefined, selected.id);
  return NextResponse.json({...selected,rows,term:listSemesters().find(term=>term.code===selected.semester)},
    {headers:{'Cache-Control':'private, no-store'}});
}

function overlaps(a:Slot,b:Slot) {
  if(weekday(a.day_of_week)!==weekday(b.day_of_week)||a.start_time>=b.end_time||b.start_time>=a.end_time) return false;
  const rules=[recurrence(a.week_pattern),recurrence(b.week_pattern)];
  const start=[a.semesterStart,b.semesterStart,...rules.map(r=>r.from)].filter(Boolean).sort().at(-1);
  const end=[a.semesterEnd,b.semesterEnd,...rules.map(r=>r.frequency==='once'?r.from:r.until)].filter(Boolean).sort()[0];
  const first=start?Date.parse(start):end?Date.parse(end)-13*day:Math.floor(Date.now()/day)*day;
  const last=end?Math.min(Date.parse(end),first+13*day):first+13*day;
  for(let date=first;date<=last;date+=day) if(occurs(a,date)&&occurs(b,date)) return true;
  return false;
}

export async function POST(request: NextRequest, context: Context) {
  const selected=await scope(request,context);
  if (!selected?.editable) return NextResponse.json({error:'课表不可编辑'}, {status:403});
  const data=editor.safeParse(await request.json().catch(()=>null));
  if (!data.success) return NextResponse.json({error:'请检查星期与开始、结束时间'}, {status:400});
  const db=getDb();
  const {id,frequency,from,until,...fields}=data.data;
  const terms=new Map(listSemesters().map(term=>[term.code,term]));
  const term=selected.semester?terms.get(selected.semester):undefined;
  if ((frequency==='once'&&!from)||((frequency==='odd'||frequency==='even')&&!from&&!term)) {
    return NextResponse.json({error:'请填写排课日期或周次起算日期'}, {status:400});
  }
  if (frequency==='once'&&from) fields.day_of_week=new Date(from).getUTCDay()||7;
  const where=and(eq(classSchedule.course_id,selected.id),eq(classSchedule.class_id,selected.classId));
  const row=db.transaction(tx=>{
    const previous=id?tx.select().from(classSchedule).where(and(where,eq(classSchedule.id,id),eq(classSchedule.is_active,true))).get():null;
    if (id&&!previous) return null;
    const week_pattern=frequency?JSON.stringify({frequency,from,until:frequency==='once'?from:until}):previous?.week_pattern??'every';
    const proposed={...fields,id:id??0,course_id:selected.id,courseName:selected.name,week_pattern,semesterStart:term?.start,semesterEnd:term?.end};
    const rows=tx.select({slot:classSchedule,name:course.name,semester:course.semester}).from(classSchedule)
      .innerJoin(course,eq(course.id,classSchedule.course_id)).where(and(eq(classSchedule.class_id,selected.classId),eq(classSchedule.is_active,true))).all();
    const other=rows.find(({slot,name,semester})=>{
      const existingTerm=semester?terms.get(semester):undefined;
      return slot.id!==id&&overlaps(proposed,{...slot,courseName:name,semesterStart:existingTerm?.start,semesterEnd:existingTerm?.end});
    });
    if (other) return null;
    if (id) return tx.update(classSchedule).set({...fields,week_pattern}).where(and(where,eq(classSchedule.id,id),eq(classSchedule.is_active,true))).returning().get();
    return tx.insert(classSchedule).values({...fields,course_id:selected.id,class_id:selected.classId,week_pattern,is_active:true}).returning().get();
  });
  if (!row) return NextResponse.json({error:'该时段与已有课程重叠，或安排已经变更'}, {status:409});
  saveDb();
  return NextResponse.json({data:row});
}

export async function DELETE(request: NextRequest, context: Context) {
  const selected=await scope(request,context);
  if (!selected?.editable) return NextResponse.json({error:'课表不可编辑'}, {status:403});
  const parsed=z.object({id:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).strict().safeParse(await request.json().catch(()=>null));
  if (!parsed.success) return NextResponse.json({error:'课时编号无效'}, {status:400});
  const db=getDb();
  const slot=db.update(classSchedule).set({is_active:false}).where(and(
    eq(classSchedule.id,parsed.data.id),eq(classSchedule.course_id,selected.id),
    eq(classSchedule.class_id,selected.classId),eq(classSchedule.is_active,true),
  )).returning({id:classSchedule.id}).get();
  if (!slot) return NextResponse.json({error:'课时不存在或已取消'}, {status:404});
  saveDb();
  return NextResponse.json({data:slot});
}
