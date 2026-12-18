import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { getDb } from '@/storage/database/db';
import { course, courseAssistant, assignment, answer } from '@/storage/database/shared/schema';
import { courseRoster } from '@/services/assignment-roster';
import { assignmentStats } from '@/lib/assignment-stats';

export async function GET(request:NextRequest) {
  const auth=await requireAuthWithStatus(request,'assistant');
  if (!auth.user) return NextResponse.json({error:'请使用助教账号登录'},{status:auth.status});
  const db=getDb();
  const courses=db.select({id:course.id,name:course.name,semester:course.semester,teacher:course.teacher_id})
    .from(courseAssistant).innerJoin(course,eq(course.id,courseAssistant.course_id))
    .where(eq(courseAssistant.assistant_id,auth.user.userId)).orderBy(course.id).all();
  const input=request.nextUrl.searchParams.get('course');
  const selected=input===null ? courses[0] : courses.find(c=>c.id===Number(input));
  if (input!==null && !selected) return NextResponse.json({error:'没有该课程的助教权限'},{status:403});
  const headers={'Cache-Control':'private, no-store'};
  const options=courses.map(({id,name,semester})=>({id,name,semester}));
  if (!selected?.teacher) return NextResponse.json({courses:options,items:[]},{headers});
  const members=courseRoster(selected.teacher,selected.id);
  const tasks=db.select({id:assignment.id,title:assignment.title,end:assignment.end_time,questions:assignment.question_ids})
    .from(assignment).where(and(eq(assignment.course_id,selected.id),eq(assignment.teacher_id,selected.teacher),
      ne(assignment.status,'draft'))).orderBy(desc(assignment.end_time),desc(assignment.id)).all();
  const submissions=tasks.length?db.select({id:answer.id,assignment_id:answer.assignment_id,
    student_id:answer.student_id,question_id:answer.question_id,is_submitted:answer.is_submitted,returned:answer.returned})
    .from(answer).where(inArray(answer.assignment_id,tasks.map(t=>t.id))).all():[];
  const items=tasks.map(task=>{
    const students=assignmentStats(members,task.questions as number[],submissions.filter(a=>a.assignment_id===task.id),[]);
    const missing=students.filter(s=>s.status==='pending').map(s=>s.studentName);
    return {id:task.id,title:task.title,end:task.end,total:students.length,missing};
  });
  return NextResponse.json({courses:options,selected:selected.id,items},{headers});
}
