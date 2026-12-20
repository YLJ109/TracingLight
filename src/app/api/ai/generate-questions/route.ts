import { NextRequest, NextResponse } from 'next/server';
import { createAIClient, invokeStructured, aiErrorResponse } from '@/lib/ai/client';
import { generationInput, validateGeneratedQuestions } from '@/lib/ai/contracts';
import { verifyNumericChoices } from '@/lib/ai/verify-choices';
import { QUESTION_GEN_SYSTEM_PROMPT, buildQuestionGenPrompt } from '@/lib/ai/prompts/question-gen';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { getDb, saveDb } from '@/storage/database/db';
import { knowledgePoint, course, question } from '@/storage/database/shared/schema';
import { eq } from 'drizzle-orm';
import { isCourseInTeacherScope } from '@/lib/teacher-scope';

export async function POST(request:NextRequest) {
  try {
    const {user,status}=await requireAuthWithStatus(request,'teacher');
    if(!user)return NextResponse.json({error:status===403?'权限不足':'未登录'},{status});
    let body:unknown;
    try{body=await request.json();}catch{return NextResponse.json({error:'请求必须是合法JSON'},{status:400});}
    const parsed=generationInput.safeParse(body);
    if(!parsed.success)return NextResponse.json({error:'出题参数无效：请选择有效知识点、题型、难度，数量为1—20，自定义要求不超过2000字'},{status:400});
    const input=parsed.data;
    const db=getDb();
    const kp=(await db.select().from(knowledgePoint).where(eq(knowledgePoint.id,input.knowledge_point_id)).limit(1).execute())[0];
    if(!kp)return NextResponse.json({error:'知识点不存在'},{status:404});
    const courseId=input.course_id??kp.course_id;
    if(!(await isCourseInTeacherScope(user.userId,courseId)))return NextResponse.json({error:'无权在该课程生成题目'},{status:403});
    if(kp.course_id!==courseId)return NextResponse.json({error:'知识点不属于该课程'},{status:400});
    const courseData=(await db.select().from(course).where(eq(course.id,courseId)).limit(1).execute())[0];
    const prompt = buildQuestionGenPrompt({
      courseName: courseData?.name || '计算机课程', knowledgePointName: kp.name,
      knowledgePointDescription: kp.description || '', questionType: input.question_type,
      difficulty: input.difficulty, count: input.count, customPrompt: input.custom_prompt,
    });
    const client=await createAIClient(undefined,{feature:'generation',actor:user,courseId});
    const generated=await invokeStructured(client,QUESTION_GEN_SYSTEM_PROMPT,prompt,0.7,value=>validateGeneratedQuestions(value,input),{signal:request.signal,max_tokens:Math.min(16000,Math.max(4096,input.count*900))});
    await verifyNumericChoices(client,generated,request.signal);
    const rows=generated.map(q=>({...q,course_id:courseId,knowledge_point_id:kp.id,source:'ai' as const}));
    // Any failed insert rolls back the whole batch. Failure must never become persisted:true.
    const inserted=input.persist?db.transaction(tx=>tx.insert(question).values(rows).returning().all()):[];
    if(input.persist)saveDb();
    return NextResponse.json({success:true,data:{generated:rows,inserted,count:rows.length,persisted:input.persist}});
  }catch(error){
    const aiError=aiErrorResponse(error);if(aiError)return aiError;
    console.error('Question generation failed:',error instanceof Error?error.name:'UnknownError');
    return NextResponse.json({success:false,error:'AI出题或保存失败，请重试；未确认保存成功'},{status:500});
  }
}
