import { visibleErrors } from '@/lib/visible-errors';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { errorBook, course } from '@/storage/database/shared/schema';
import { eq } from 'drizzle-orm';
import { createAIClient, invokeStructured, aiErrorResponse } from '@/lib/ai/client';
import { verifyNumericChoices } from '@/lib/ai/verify-choices';
import { QUESTION_GEN_SYSTEM_PROMPT, buildQuestionGenPrompt } from '@/lib/ai/prompts/question-gen';
import { validateGeneratedQuestions } from '@/lib/ai/contracts';
import { practiceTopic,savePractice } from '@/services/student-practice';

/**
 * 举一反三 · 即时练习 —— 生成（P1-2）
 * 学生从错题一键生成同知识点变式练习（3 题，仅客观题，AI 生成但不入题库）。
 * 题目与答案保存在服务端内存（practiceStore），前端仅拿到题目内容；判分在 /submit 服务端完成，答案不泄露。
 */

export async function POST(request: NextRequest) {
  try {
    const authUser = await requireAuth(request, 'student');
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const body = await request.json().catch(()=>null);
    const error_book_id = Number(body?.error_book_id) || null;
    const kpIdFromBody = Number(body?.knowledge_point_id) || null;
    if (!error_book_id && !kpIdFromBody) {
      return NextResponse.json({ error: '缺少 error_book_id 或 knowledge_point_id' }, { status: 400 });
    }

    const db = getDb();
    let kpId = kpIdFromBody;
    if (error_book_id) {
      // 归属校验：只能为自己错题生成练习
      const err = (await db.select().from(errorBook).where(visibleErrors(authUser.userId, Number(error_book_id))).limit(1).execute())[0];
      if (!err) return NextResponse.json({ error: '错题不存在' }, { status: 404 });
      if (err.student_id !== authUser.userId) {
        return NextResponse.json({ error: '无权操作该错题' }, { status: 403 });
      }
      kpId = err.knowledge_point_id;
    }

    const kp=kpId?practiceTopic(authUser.userId,kpId):null;
    if(!kp)return NextResponse.json({error:'知识点不存在或不可用'},{status:404});
    const courseData = (await db.select({ name: course.name }).from(course).where(eq(course.id, kp.course_id)).limit(1).execute())[0];

    // 练习题型：单选题，便于即时判分
    const client = await createAIClient(undefined,{feature:'practice',actor:authUser,courseId:kp.course_id});
    const prompt = buildQuestionGenPrompt({
      courseName: courseData?.name || '课程',
      knowledgePointName: kp.name,
      knowledgePointDescription: kp.description || '',
      questionType: 'single_choice',
      difficulty: 'medium',
      count: 3,
    });
    const questions=await invokeStructured(client,QUESTION_GEN_SYSTEM_PROMPT,prompt,0.3,
      value=>validateGeneratedQuestions(value,{count:3,question_type:'single_choice',difficulty:'medium'}),
      {signal:request.signal});
    await verifyNumericChoices(client,questions,request.signal);
    if(!practiceTopic(authUser.userId,kp.id))return NextResponse.json({error:'知识点已不可用'},{status:403});
    const practiceId=savePractice(authUser.userId,kp.id,questions.map(q=>({...q,default_score:10})));
    return NextResponse.json({
      success: true,
      data: {
        practice_id: practiceId,
        knowledge_point: { id: kp.id, name: kp.name },
        questions: questions.map((q, i) => ({
          index: i,
          content: q.content,
          question_type: q.question_type,
          difficulty: q.difficulty,
          options: q.options,
          default_score: q.default_score,
        })),
      },
    });
  } catch (e) {
    if(e instanceof Response)return e;
    const cfgErr = aiErrorResponse(e);
    if (cfgErr) return cfgErr;
    console.error('Practice generate error',e instanceof Error?e.name:'unknown');
    return NextResponse.json({ error: '生成练习失败，请稍后重试' }, { status: 500 });
  }
}
