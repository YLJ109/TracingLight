import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/server-auth';
import { submitPractice } from '@/services/student-practice';
import { invalidateKnowledgeGraph } from '../../knowledge-graph/route';

const submission=z.object({
  practice_id:z.string().min(1).max(100),
  answers:z.array(z.object({index:z.number().int().nonnegative(),student_answer:z.enum(['A','B','C','D'])})).length(3),
});

export async function POST(request:NextRequest) {
  try {
    const student=await requireAuth(request,'student');
    if(!student)return NextResponse.json({error:'未登录'},{status:401});
    const input=submission.safeParse(await request.json().catch(()=>null));
    if(!input.success)return NextResponse.json({error:'请检查练习编号及作答选项'},{status:400});
    const result=submitPractice(student.userId,input.data.practice_id,input.data.answers);
    if(result.status!==200)return NextResponse.json({error:result.error},{status:result.status});
    invalidateKnowledgeGraph(student.userId);
    return NextResponse.json({success:true,data:result.data});
  } catch(error) {
    if(error instanceof Response)return error;
    console.error('Practice submit error',error instanceof Error?error.name:'unknown');
    return NextResponse.json({error:'提交失败，请稍后重试'},{status:500});
  }
}
