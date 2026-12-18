import { visibleErrors } from '@/lib/visible-errors';
import { NextRequest, NextResponse } from "next/server";
import { createAIClient, HeaderUtils, invokeStructured, aiErrorResponse } from "@/lib/ai/client";
import { ERROR_ANALYSIS_SYSTEM_PROMPT, buildErrorAnalysisPrompt } from "@/lib/ai/prompts/error-analysis";
import { getDb, saveDb } from "@/storage/database/db";
import { errorBook, user, question, knowledgePoint } from "@/storage/database/shared/schema";
import { eq } from "drizzle-orm";
import { requireAuth } from "@/lib/server-auth";
import { savedErrorAnalysis, validateErrorAnalysis } from '@/lib/ai/contracts';

export async function POST(request: NextRequest) {
  try {
    const userAuth = await requireAuth(request, 'student');
    if (!userAuth) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const body = await request.json().catch(()=>null);
    const error_book_id=Number(body?.error_book_id);
    if(!Number.isSafeInteger(error_book_id) || error_book_id<1){
      return NextResponse.json(
        { error: "缺少必要参数：error_book_id" },
        { status: 400 }
      );
    }

    const db = getDb();

    // 1. 获取错题信息
    const ebRows = await db.select().from(errorBook).where(visibleErrors(userAuth.userId, Number(error_book_id))).limit(1).execute();
    const ebData = ebRows[0] || null;

    if (!ebData) {
      return NextResponse.json({ error: "错题不存在" }, { status: 404 });
    }

    // 校验错题归属当前学生，防止越权解析/篡改他人错题（IDOR）
    if (ebData.student_id !== userAuth.userId) {
      return NextResponse.json({ error: "无权操作该错题" }, { status: 403 });
    }

    // 单独查询关联的 question 和 knowledge_point（练习类错题无题库 question_id，跳过 AI 解析）
    const questionData = ebData.question_id
      ? ((await db.select().from(question).where(eq(question.id, ebData.question_id)).limit(1).execute())[0] || null)
      : null;

    const kpRows = await db.select().from(knowledgePoint).where(eq(knowledgePoint.id, ebData.knowledge_point_id)).limit(1).execute();
    const kp = kpRows[0] || null;

    if (!questionData || !kp) {
      return NextResponse.json({ error: "错题关联数据不完整" }, { status: 404 });
    }

    const cached=ebData.similar_questions && savedErrorAnalysis(ebData,questionData.question_type);
    if(cached)return NextResponse.json({success:true,data:cached});

    // 2. 获取学生层级
    const studentRows = await db.select({ student_level: user.student_level }).from(user).where(eq(user.id, ebData.student_id)).limit(1).execute();
    const studentData = studentRows[0] || null;

    // 3. 调用 AI 错题解析
    const customHeaders = HeaderUtils.extractForwardHeaders(request.headers);
    const client = await createAIClient(customHeaders,{feature:'mistakes',actor:userAuth,courseId:kp.course_id});

    const prompt = buildErrorAnalysisPrompt({
      questionType:questionData.question_type,
      options:questionData.options,
      questionContent: questionData.content,
      studentAnswer: ebData.student_answer || "",
      correctAnswer: questionData.answer,
      errorType: ebData.error_type || "concept_confusion",
      knowledgePointName: kp.name,
      studentLevel: studentData?.student_level || "medium",
    });

    const result=await invokeStructured(client,ERROR_ANALYSIS_SYSTEM_PROMPT,prompt,0.3,
      value=>validateErrorAnalysis(value,questionData.question_type),{signal:request.signal});

    const saved=db.transaction(tx=>{
      const record=tx.select({id:errorBook.id}).from(errorBook)
        .where(visibleErrors(userAuth.userId,error_book_id)).get();
      if(!record)return false;
      tx.update(errorBook).set(result).where(eq(errorBook.id,error_book_id)).run();
      tx.insert(question).values(result.similar_questions.map(q=>({
        ...q,course_id:kp.course_id,knowledge_point_id:ebData.knowledge_point_id,
        question_type:questionData.question_type,difficulty:'medium' as const,
        default_score:10,source:'ai_error_analysis' as const,
      }))).run();
      return true;
    });
    if(!saved)return NextResponse.json({error:'错题已不可用'},{status:404});
    saveDb();

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error) {
    if(error instanceof Response)return error;
    const cfgErr = aiErrorResponse(error);
    if (cfgErr) return cfgErr;
    console.error("Error analysis failed",error instanceof Error?error.name:"unknown");
    return NextResponse.json(
      { error: "错题解析失败，请稍后重试" },
      { status: 500 }
    );
  }
}
