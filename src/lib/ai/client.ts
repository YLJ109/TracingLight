import { DEEPSEEK_MODEL, DEEPSEEK_URL, usesDeepSeek } from './provider';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { AIServiceError, AIOutputError, parseStructuredContent } from './contracts';
import { createHash } from 'node:crypto';
import { logUsage, reserveModelCall, type UsageContext } from '@/services/model-usage';
import { getDb } from '@/storage/database/db';
import { systemConfig } from '@/storage/database/shared/schema';

const ZHIPU_BASE_URL = process.env.ZHIPU_BASE_URL || 'https://open.bigmodel.cn/api/paas/v4';
const ZHIPU_MODEL = process.env.ZHIPU_MODEL || 'glm-4.7-flash';

/**
 * AI 服务未配置错误：前端据此弹窗引导到管理端配置
 */
export class AIConfigError extends Error {
  code = 'AI_NOT_CONFIGURED';
  constructor(message?: string) {
    super(message || 'AI 服务未配置，请管理员前往「管理端 → 系统设置」配置 AI 服务（API 地址 / Key / 模型）');
    this.name = 'AIConfigError';
  }
}

export function isAIConfigError(e: unknown): e is AIConfigError {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'AI_NOT_CONFIGURED';
}

/** 形如占位符/示例的 Key，视为「未配置」，避免调用模型返回 401 */
const PLACEHOLDER_KEYS = [
  'your_zhipu_api_key_here',
  'your_api_key',
  'your-zhipu-api-key',
  'sk-your-key',
  'placeholder',
  'put_your_api_key_here',
  'changeme',
];

export function isPlaceholderKey(key: string): boolean {
  return PLACEHOLDER_KEYS.includes(key.trim().toLowerCase());
}

interface RuntimeConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  pinned?: boolean;
}

async function getRuntimeConfig(): Promise<RuntimeConfig> {
  // 地址、密钥和模型成组切换，避免将本机密钥发送至数据库中的旧地址。
  if (usesDeepSeek()) {
    const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
    if (!apiKey || isPlaceholderKey(apiKey)) throw new AIConfigError('请管理员检查服务端 DeepSeek 密钥');
    return { apiKey, baseUrl: DEEPSEEK_URL, model: DEEPSEEK_MODEL, pinned: true };
  }
  let baseUrl = ZHIPU_BASE_URL;
  let model = ZHIPU_MODEL;
  let apiKey = process.env.ZHIPU_API_KEY || '';
  try {
    // 从管理端 system_config 读取（DB 优先，env 兜底）。静态导入经 Next 打包正确解析，生产亦生效。
    const rows = await getDb().select().from(systemConfig).execute();
    const map = new Map(rows.map((r: { key: string; value: string | null }) => [r.key, r.value]));
    if (map.get('ai_base_url')) baseUrl = String(map.get('ai_base_url'));
    if (map.get('ai_model')) model = String(map.get('ai_model'));
    const configuredKey = String(map.get('ai_api_key') || '').trim();
    if (configuredKey && !isPlaceholderKey(configuredKey)) apiKey = configuredKey;
  } catch { /* DB 未就绪 → 用 env 兜底 */ }
  // 空值或占位符都视为「未配置」，给出可操作提示而非拿假 Key 调接口 401
  apiKey = apiKey.trim();
  if (!apiKey || isPlaceholderKey(apiKey)) throw new AIConfigError();
  return { apiKey, baseUrl, model };
}

type MessageContent =
  | string
  | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: MessageContent;
}

/** 图片理解（多模态出题等）：视觉模型提取图片中的内容 */
export async function extractTextFromImage(
  imageBase64: string,
  prompt: string,
  visionModel = 'glm-4v-flash',
  context?: UsageContext
): Promise<string> {
  const client = await createAIClient(undefined, context);
  const dataUrl = imageBase64.startsWith('data:') ? imageBase64 : `data:image/png;base64,${imageBase64}`;
  const response = await client.invoke(
    [
      { role: 'user', content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: dataUrl } },
      ] },
    ],
    { model: visionModel, temperature: 0.1, max_tokens: 2000 }
  );
  return response.content;
}

interface InvokeOptions {
  validationAttempt?: number;
  model?: string;
  temperature?: number;
  max_tokens?: number;
  signal?: AbortSignal;
}

interface StreamChunk {
  content: string;
}

export const HeaderUtils = {
  extractForwardHeaders(_headers?: Headers | Record<string, string>): Record<string, string> {
    return {};
  },
};

class ChatClient {
  private readonly pending = new Map<string,Promise<{content:string}>>();
  constructor(private readonly config: RuntimeConfig, private readonly context?: UsageContext) {}

  private async request(messages: ChatMessage[], options: InvokeOptions, stream: boolean) {
    const { baseUrl, apiKey, pinned } = this.config;
    const model = pinned ? this.config.model : options.model ?? this.config.model;
    const { temperature = 0.3, max_tokens = 4096 } = options;
    let response: Response;
    try {
      response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        redirect: 'error',
        body: JSON.stringify({
          model, messages, temperature, max_tokens,
          ...(stream ? { stream: true } : {}),
          ...(stream && pinned ? { stream_options: { include_usage: true } } : {}),
          ...(pinned || model === 'glm-4.7-flash' ? { thinking: { type: 'disabled' } } : {}),
        }),
        signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
      });
    } catch {
      if (options.signal?.aborted) throw new AIServiceError('AI_CANCELLED', 499, '已取消生成');
      throw new AIServiceError('AI_UNAVAILABLE', 503, 'AI服务连接失败或超时，请稍后重试');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 402 || response.status === 429) throw new AIServiceError('AI_RATE_LIMITED', 429, 'AI服务限流或额度受限，请稍后重试');
      if (response.status === 401 || response.status === 403) throw new AIServiceError('AI_AUTH_FAILED', 503, 'AI服务认证失败，请管理员检查服务配置');
      throw new AIServiceError('AI_UNAVAILABLE', 502, 'AI服务暂不可用，请稍后重试');
    }
    return { response, model };
  }

  async invoke(messages: ChatMessage[], options: InvokeOptions = {}): Promise<{ content: string }> {
    // Scope reuse to one client. Independent cancellation and Worker retries keep their own semantics.
    if (options.signal || process.env.AI_EXECUTION_MODE === 'worker') return this.run(messages, options);
    const key = createHash('sha256').update(JSON.stringify([messages,options])).digest('hex');
    const existing = this.pending.get(key);
    if (existing) return existing;
    const result = this.run(messages,options).finally(()=>this.pending.delete(key));
    this.pending.set(key,result);
    return result;
  }

  private async run(messages: ChatMessage[], options: InvokeOptions) {
    if (process.env.AI_EXECUTION_MODE === 'worker') {
      if (messages.some(message => typeof message.content !== 'string')) {
        if (usesDeepSeek()) {
          const direct = new ChatClient(await getRuntimeConfig(), this.context);
          return direct.invokeDirect(messages, options);
        }
        throw new AIServiceError('AI_UNAVAILABLE', 503, '任务模式暂不支持图片输入');
      }
      const { invokeWorker } = await import('./worker-client');
      const routing = {
        provider: this.config.pinned ? 'deepseek' as const : 'legacy' as const,
        model: this.config.pinned ? this.config.model : options.model ?? this.config.model,
      };
      const release = reserveModelCall();
      try {
        const response = await invokeWorker(messages as { role: string; content: string }[], routing, options);
        logUsage(routing.model,undefined,this.context);
        return response;
      } finally { release(); }
    }
    return this.invokeDirect(messages, options);
  }

  private async invokeDirect(messages: ChatMessage[], options: InvokeOptions) {
    const release = reserveModelCall();
    try {
      const { response, model } = await this.request(messages, options, false);
      let data;
      try { data = await response.json(); } catch { throw new AIOutputError(); }
      logUsage(model,data?.usage,this.context);
      const choice = data?.choices?.[0];
      if (choice?.finish_reason === 'length' || choice?.finish_reason === 'content_filter') throw new AIOutputError();
      const content = choice?.message?.content;
      if (typeof content !== 'string' || !content.trim()) throw new AIOutputError();
      return { content };
    } finally { release(); }
  }

  async *stream(messages: ChatMessage[], options: InvokeOptions = {}): AsyncGenerator<StreamChunk> {
    const direct = process.env.AI_EXECUTION_MODE === 'worker' ? new ChatClient(await getRuntimeConfig(), this.context) : this;
    const release = reserveModelCall();
    try { yield* direct.streamDirect(messages, options); }
    finally { release(); }
  }

  private async *streamDirect(messages: ChatMessage[], options: InvokeOptions = {}): AsyncGenerator<StreamChunk> {
    const { response, model } = await this.request(messages, options, true);
    let usage: Parameters<typeof logUsage>[1];
    const reader = response.body?.getReader();
    if (!reader) throw new Error('无法获取响应流');

    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          if (this.config.pinned) throw new AIOutputError();
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const jsonStr = trimmed.slice(6);
          if (jsonStr === '[DONE]') return;

          let parsed;
          try { parsed = JSON.parse(jsonStr); } catch { throw new AIOutputError(); }
          if (parsed.usage) usage = parsed.usage;
          const choice = parsed.choices?.[0];
          if (choice?.finish_reason === 'length' || choice?.finish_reason === 'content_filter') {
            throw new AIOutputError();
          }
          const content = choice?.delta?.content;
          if (typeof content === 'string' && content) yield { content };
        }
      }
    } finally {
      logUsage(model, usage, this.context);
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}

export async function createAIClient(_headers?: Record<string, string>, context?: UsageContext): Promise<ChatClient> {
  if (process.env.AI_EXECUTION_MODE === 'worker') {
    // Only model selection crosses the queue. Credentials and endpoints stay on the Worker.
    const pinned = usesDeepSeek();
    const model = pinned ? DEEPSEEK_MODEL : getDb()
      .select({ value: systemConfig.value }).from(systemConfig)
      .where(eq(systemConfig.key, 'ai_model')).get()?.value?.trim() || ZHIPU_MODEL;
    return new ChatClient({ apiKey: '', baseUrl: '', model, pinned },context);
  }
  return new ChatClient(await getRuntimeConfig(), context);
}

/**
 * Invoke LLM with structured JSON output parsing
 * 保持与原接口完全兼容
 */
export async function invokeStructured<T>(
  client: ChatClient,
  systemPrompt: string,
  userPrompt: string,
  temperature = 0.3,
  validate?: (value: unknown) => T,
  options: InvokeOptions = {},
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];
    if (attempt) messages.push({ role: 'user', content: '上一份输出未通过格式或业务校验。请严格按要求返回完整JSON，核对题型、数量、答案及满分，不输出解释性前后文。' });
    try {
      const response = await client.invoke(messages, { ...options, validationAttempt: attempt, temperature: attempt ? 0.1 : temperature });
      const value = parseStructuredContent(response.content);
      return validate ? validate(value) : value as T;
    } catch (error) {
      // Never log model/student content or retry authentication, network and quota failures.
      if (!(error instanceof AIOutputError) || attempt === 2) throw error;
    }
  }
  throw new AIOutputError();
}

/**
 * 统一处理：AI 服务未配置 → 503 + code，供前端弹窗引导到管理端配置；其他错误返回 null 走原逻辑
 */
export function aiErrorResponse(e: unknown): NextResponse | null {
  if (e instanceof AIServiceError) {
    return NextResponse.json({ success: false, code: e.code, error: e.message }, { status: e.status });
  }
  if (isAIConfigError(e)) {
    return NextResponse.json(
      { code: 'AI_NOT_CONFIGURED', error: 'AI 服务未配置，请联系管理员检查模型密钥' },
      { status: 503 }
    );
  }
  return null;
}
