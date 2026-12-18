import { assistantSettings } from '@/lib/ai/provider';
import { NextRequest, NextResponse } from "next/server";
import { createAIClient , aiErrorResponse } from "@/lib/ai/client";
import { requireAuth } from "@/lib/server-auth";
import { getDb, saveDb } from "@/storage/database/db";
import { qaSession, qaMessage } from "@/storage/database/shared/schema";
import { sql, inArray } from "drizzle-orm";
import { eq, and, desc } from "drizzle-orm";
import { buildUserContent, VISION_MODEL, type IncomingAttachment } from "@/lib/ai/attachments";
import { aiRateLimit } from "@/lib/ai/ratelimit";

import { SYSTEM_PROMPT, courseEvidence } from '@/lib/ai/course-context';

export async function GET(request: NextRequest) {
  try {
    const authUser = await requireAuth(request);
    if (!authUser) return NextResponse.json({ error: "未登录" }, { status: 401 });
    const db = getDb();

    // 会话列表（不含消息——消息按需经 /session?id= 加载，避免列表接口随历史膨胀）
    const sessions = await db.select({
      id: qaSession.id,
      title: qaSession.title,
      created_at: qaSession.created_at,
      updated_at: qaSession.updated_at,
    }).from(qaSession)
      .where(eq(qaSession.user_id, authUser.userId))
      .orderBy(desc(qaSession.updated_at), desc(qaSession.id))
      .execute();

    // M4：把逐会话 N+1 条 count 查询，改为一条按 session 分组的聚合查询
    let counts = new Map<number, number>();
    if (sessions.length > 0) {
      const sessionIds = sessions.map((s) => s.id);
      const rows = await db.select({
        session_id: qaMessage.session_id,
        cnt: sql<number>`count(*)`,
      }).from(qaMessage)
        .where(inArray(qaMessage.session_id, sessionIds))
        .groupBy(qaMessage.session_id)
        .execute();
      counts = new Map(rows.map((r) => [r.session_id, Number(r.cnt) ?? 0]));
    }

    return NextResponse.json({
      success: true,
      data: sessions.map((s) => ({ ...s, message_count: counts.get(s.id) || 0 })),
    });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === "number") return e as NextResponse;
    console.error("AI assistant history error:", e);
    return NextResponse.json({ error: "获取会话失败" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await requireAuth(request);
    if (!authUser) return NextResponse.json({ error: "未登录" }, { status: 401 });
    const db = getDb();
    const body = await request.json();
    const message: string = (body.message || '').trim();
    const rawAttachments = Array.isArray(body.attachments) ? body.attachments as IncomingAttachment[] : [];
    if (!message && rawAttachments.length === 0) {
      return NextResponse.json({ error: "消息不能为空" }, { status: 400 });
    }
    // M2：每用户限流 + 输入长度上限，防止无限制调用烧 AI 费用
    if (!aiRateLimit(`assistant:${authUser.userId}`)) {
      return NextResponse.json({ error: "提问过于频繁，请稍后再试" }, { status: 429 });
    }
    if (message.length > 4000) {
      return NextResponse.json({ error: "提问内容过长（上限 4000 字）" }, { status: 400 });
    }

    // 构造本轮 user content：图片多模态 + 文件文本注入；并产出持久化元数据
    const build = buildUserContent(message, rawAttachments);
    const titleFallback = (rawAttachments[0]?.name || message || '').slice(0, 20);

    // 获取或创建会话
    let sessionId = body.session_id ? Number(body.session_id) : null;
    if (sessionId) {
      const s = (await db.select().from(qaSession)
        .where(and(eq(qaSession.id, sessionId), eq(qaSession.user_id, authUser.userId)))
        .execute())[0];
      if (!s) sessionId = null;
    }
    if (!sessionId) {
      const created = await db.insert(qaSession).values({
        user_id: authUser.userId,
        title: message.slice(0, 20) || titleFallback,
      }).returning().execute();
      sessionId = created[0]?.id;
    }

    const settings = assistantSettings(SYSTEM_PROMPT, false);
    const latestMsgs = await db.select().from(qaMessage)
      .where(eq(qaMessage.session_id, sessionId!))
      .orderBy(desc(qaMessage.id))
      .limit(settings.history)
      .execute();
    const historyMsgs = latestMsgs.reverse();

    // 保存用户消息
    await db.insert(qaMessage).values({ session_id: sessionId!, role: 'user', content: message, attachment: build.persist ? JSON.stringify(build.persist) : null }).execute();

    const { context: contextBlock, links, mode, courseId } = await courseEvidence(authUser, message, request.signal);
    const client = await createAIClient(undefined,{feature:'assistant',actor:authUser,courseId});
    const messages = [
      { role: "system" as const, content: settings.prompt + contextBlock },
      ...historyMsgs
        .filter((m) => m.role && m.content)
        .map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
      { role: "user" as const, content: build.content },
    ];
    // 含图片 → 本轮切换视觉模型
    const result = await client.invoke(messages, { model: build.hasImage ? VISION_MODEL : undefined, temperature: 0.5, max_tokens: settings.maxTokens, signal: request.signal });

    const reply = result.content + links;
    // 保存 AI 回复
    await db.insert(qaMessage).values({ session_id: sessionId!, role: 'assistant', content: reply }).execute();
    await db.update(qaSession).set({ updated_at: new Date().toISOString() })
      .where(eq(qaSession.id, sessionId!)).execute();
    saveDb();

    return NextResponse.json({ success: true, data: { reply, session_id: sessionId } }, { headers: { 'X-Course-Retrieval': mode } });
  } catch (error) {
    if (error instanceof Response) return error;
    const cfgErr = aiErrorResponse(error);
    if (cfgErr) return cfgErr;
    console.error("AI assistant request failed");
    return NextResponse.json(
      { error: "AI 答疑失败，请稍后重试" },
      { status: 500 }
    );
  }
}
