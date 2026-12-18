import { assistantSettings } from '@/lib/ai/provider';
import { NextRequest, NextResponse } from "next/server";
import { createAIClient, isAIConfigError } from "@/lib/ai/client";
import { requireAuth } from "@/lib/server-auth";
import { getDb, saveDb } from "@/storage/database/db";
import { qaSession, qaMessage } from "@/storage/database/shared/schema";
import { eq, and, desc } from "drizzle-orm";
import { buildUserContent, VISION_MODEL, type IncomingAttachment } from "@/lib/ai/attachments";
import { aiRateLimit } from "@/lib/ai/ratelimit";

import { SYSTEM_PROMPT, courseEvidence } from '@/lib/ai/course-context';

/**
 * AI 答疑 · 流式输出（SSE）
 * 逐 token 推送回答（打字机效果）；流结束后落库（会话/消息持久化与非流式接口一致）。
 * 事件格式：
 *   data: {"session_id": 1}            首帧，返回会话 id
 *   data: {"delta": "..."}             增量文本
 *   data: {"done": true}               结束
 *   data: {"error": "..."}             出错（前端降级到非流式接口）
 */
export async function POST(request: NextRequest) {
  const authUser = await requireAuth(request);
  if (!authUser) return NextResponse.json({ error: "未登录" }, { status: 401 });

  let body: { message?: string; session_id?: number; attachments?: IncomingAttachment[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }
  const message = (body.message || '').trim();
  const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
  if (!message && rawAttachments.length === 0) return NextResponse.json({ error: "消息不能为空" }, { status: 400 });
  // M2：每用户限流 + 输入长度上限
  if (!aiRateLimit(`assistant:${authUser.userId}`)) {
    return NextResponse.json({ error: "提问过于频繁，请稍后再试" }, { status: 429 });
  }
  if (message.length > 4000) {
    return NextResponse.json({ error: "提问内容过长（上限 4000 字）" }, { status: 400 });
  }

  // 构造本轮 user content：图片多模态 + 文件文本注入；并产出持久化元数据
  const build = buildUserContent(message, rawAttachments);
  const titleFallback = (rawAttachments[0]?.name || message || '').slice(0, 20);

  const db = getDb();
  // 会话归属：只能续写本人会话（与非流式接口一致）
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

  const settings = assistantSettings(SYSTEM_PROMPT, true);
  const latestMsgs = await db.select().from(qaMessage)
    .where(eq(qaMessage.session_id, sessionId!))
    .orderBy(desc(qaMessage.id))
    .limit(settings.history)
    .execute();
  const historyMsgs = latestMsgs.reverse();
  await db.insert(qaMessage).values({ session_id: sessionId!, role: 'user', content: message, attachment: build.persist ? JSON.stringify(build.persist) : null }).execute();
  try { saveDb(); } catch { /* 定时持久化兜底 */ }

  const { context, links, mode, courseId } = await courseEvidence(authUser, message, request.signal);
  const messages = [
    { role: "system" as const, content: settings.prompt + context },
    ...historyMsgs
      .filter((m) => m.role && m.content)
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    { role: "user" as const, content: build.content },
  ];
  // 含图片 → 本轮切换视觉模型；否则沿用默认（纯文本）
  const model = build.hasImage ? VISION_MODEL : undefined;

  const encoder = new TextEncoder();
  const sid = sessionId!;
  const userId = authUser.userId;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: Record<string, unknown>) => {
        try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`)); } catch { /* 客户端断开 */ }
      };
      send({ session_id: sid });

      let fullContent = '';
      try {
        // 自动标题：默认标题的会话在首条消息后改为消息摘要（豆包式）
        try {
          const sess = (await db.select().from(qaSession).where(eq(qaSession.id, sid)).execute())[0];
          if (sess && (!sess.title || sess.title === '新的对话')) {
            await db.update(qaSession).set({ title: message.slice(0, 20) || titleFallback }).where(eq(qaSession.id, sid)).execute();
          }
        } catch { /* 标题更新失败不影响主流程 */ }
        const client = await createAIClient(undefined,{feature:'assistant',actor:authUser,courseId});
        // 传入 request.signal：客户端断开/取消时中止上游生成，避免继续烧钱
        for await (const chunk of client.stream(messages, { model, temperature: 0.5, max_tokens: settings.maxTokens, signal: request.signal })) {
          if (request.signal?.aborted) break;
          if (chunk.content) {
            fullContent += chunk.content;
            send({ delta: chunk.content });
          }
        }
        if (request.signal.aborted || !fullContent.trim()) throw new Error('Incomplete assistant response');
        if (links) { fullContent += links; send({ delta: links }); }
        // 流结束：落库 assistant 回复（与非流式接口持久化一致）
        await db.insert(qaMessage).values({ session_id: sid, role: 'assistant', content: fullContent }).execute();
        await db.update(qaSession).set({ updated_at: new Date().toISOString() })
          .where(and(eq(qaSession.id, sid), eq(qaSession.user_id, userId)))
          .execute();
        try { saveDb(); } catch { /* 定时持久化兜底 */ }
        send({ done: true });
      } catch (e) {
        console.error("AI assistant stream error:", e);
        // 出错：把已生成的部分保存，并通知前端
        if (fullContent) {
          try {
            await db.insert(qaMessage).values({ session_id: sid, role: 'assistant', content: fullContent + '\n\n（回复中断）' }).execute();
            try { saveDb(); } catch { /* 定时持久化兜底 */ }
          } catch { /* 忽略落库失败 */ }
        }
        // AI 未配置时给出明确的引导提示，其余情况才提示重试
        const isConfigErr = isAIConfigError(e);
        send({ error: isConfigErr ? 'AI 服务未配置，请联系管理员检查模型密钥' : 'AI 回复中断，请重试', partial: fullContent, code: isConfigErr ? 'AI_NOT_CONFIGURED' : 'ERROR' });
      } finally {
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'X-Course-Retrieval': mode,
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
