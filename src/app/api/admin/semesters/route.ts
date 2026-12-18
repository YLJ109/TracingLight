import { NextResponse } from 'next/server';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { changeSemester, semesterChange, SemesterConflict } from '@/services/semesters';

const failure=(error:string,status:number)=>NextResponse.json({error},{status});

export async function POST(request:Request) {
  const {user,status}=await requireAuthWithStatus(request,'admin');
  if(!user) return failure('仅管理员可维护学期',status);
  const parsed=semesterChange.safeParse(await request.json().catch(()=>null));
  if(!parsed.success) {
    const issue=parsed.error.issues[0];
    return failure(issue?.code==='custom'?issue.message:'请核对学年、学期和起止日期',400);
  }
  try {
    return NextResponse.json({id:changeSemester(user,parsed.data)});
  } catch(error) {
    if(error instanceof SemesterConflict) return failure(error.message,409);
    return failure('学期保存结果未确认，请刷新后核对',500);
  }
}
