import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb, initDb } from '../src/storage/database/db';
import { systemConfig } from '../src/storage/database/shared/schema';
import { createAIClient } from '../src/lib/ai/client';

test('queue carries the selected model without credentials or provider endpoints', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'tl-model-sync-'));
  const env = {...process.env};
  t.after(() => {
    closeDb();
    process.env = env;
    rmSync(folder, { recursive:true, force:true });
  });
  Object.assign(process.env, {
    DATABASE_PATH:join(folder,'isolated.db'), AI_EXECUTION_MODE:'worker',
    AI_SERVICE_URL:'http://localhost', AI_SERVICE_TOKEN:'x'.repeat(32), AI_PROVIDER:'legacy',
  });
  await initDb();
  getDb().insert(systemConfig).values([
    {key:'ai_model',value:'local-test'}, {key:'ai_api_key',value:'private-synthetic'},
    {key:'ai_base_url',value:'https://example.invalid'},
  ]).run();
  const jobs: Record<string, unknown>[] = [];
  t.mock.method(globalThis,'fetch',async (_url: string, options: RequestInit) => {
    if (options.method === 'POST') jobs.push(JSON.parse(String(options.body)));
    return Response.json({state:'succeeded',result:'ok'});
  });
  const messages = [{role:'user' as const,content:'synthetic'}];
  await (await createAIClient()).invoke(messages);
  process.env.AI_PROVIDER='deepseek';
  await (await createAIClient()).invoke(messages,{model:'override'});
  assert.deepEqual(jobs.map(job => [job.provider,job.model]), [
    ['legacy','local-test'], ['deepseek','deepseek-flash'],
  ]);
  for (const job of jobs) {
    assert.deepEqual(Object.keys(job).sort(),['id','max_tokens','messages','model','provider','temperature']);
    assert.doesNotMatch(JSON.stringify(job),/private-synthetic|example\.invalid/);
  }
});
