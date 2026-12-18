import { workerRequestId } from '@/modules/jobs/execution';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { AIServiceError } from './contracts';

export async function invokeWorker(
  messages: { role: string; content: string }[],
  routing: { provider: 'deepseek' | 'legacy'; model: string },
  options: { validationAttempt?: number; temperature?: number; max_tokens?: number; signal?: AbortSignal },
): Promise<{ content: string }> {
  const base = process.env.AI_SERVICE_URL;
  const token = process.env.AI_SERVICE_TOKEN;
  if (!base || !token || token.length < 32) throw new AIServiceError('AI_UNAVAILABLE', 503, 'AI任务服务未配置');
  const payload = { ...routing, messages, temperature: options.temperature ?? 0.3, max_tokens: options.max_tokens ?? 4096 };
  const stableId = workerRequestId([options.validationAttempt ?? 0, payload]);
  const id = stableId ?? randomUUID();
  const endpoint = base.replace(/\/$/, '') + '/jobs';
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(180_000)]) : AbortSignal.timeout(180_000);
  try {
    const submitted = await fetch(endpoint, { method: 'POST', headers, signal, redirect: 'error',
      body: JSON.stringify({ id, ...payload }) });
    if (!submitted.ok) throw new Error('Submission failed');
    while (true) {
      await delay(750, undefined, { signal });
      const response = await fetch(`${endpoint}/${id}`, { headers, signal, redirect: 'error', cache: 'no-store' });
      if (!response.ok) throw new Error('Status unavailable');
      const job = await response.json();
      if (job.state === 'succeeded' && typeof job.result === 'string') return { content: job.result };
      if (job.state === 'failed' || job.state === 'cancelled') throw new Error('Execution failed');
    }
  } catch {
    // A recovered job can still be consuming this same result.
    if (!stableId) await fetch(`${endpoint}/${id}`, { method: 'DELETE', headers, redirect: 'error', signal: AbortSignal.timeout(3000) }).catch(() => undefined);
    if (options.signal?.aborted) throw new AIServiceError('AI_CANCELLED', 499, '已取消生成');
    throw new AIServiceError('AI_UNAVAILABLE', 503, 'AI任务执行失败或超时，请稍后重试');
  }
}
