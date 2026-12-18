import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, initDb } from '../src/storage/database/db';
import { AIConfigError, createAIClient } from '../src/lib/ai/client';
import { buildQuestionGenPrompt } from '../src/lib/ai/prompts/question-gen';
import { validateGeneratedQuestions } from '../src/lib/ai/contracts';
import { assistantSettings } from '../src/lib/ai/provider';

const dir = mkdtempSync(join(tmpdir(), 'tl-deepseek-'));
const messages = [{ role: 'user' as const, content: 'fixture' }];
const original = globalThis.fetch;

before(async () => {
  Object.assign(process.env, {
    DATABASE_PATH: join(dir, 'synthetic.db'), AI_PROVIDER: 'deepseek',
    AI_EXECUTION_MODE: 'direct', DEEPSEEK_API_KEY: 'synthetic', ZHIPU_API_KEY: 'other',
  });
  await initDb();
});
after(() => {
  globalThis.fetch = original;
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

test('Flash ignores legacy overrides for direct, image and streamed requests', async () => {
  const calls: RequestInit[] = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    calls.push(init!);
    const choice = { content: 'ok', reasoning_content: 'ignored' };
    return JSON.parse(String(init?.body)).stream
      ? new Response('data: '+JSON.stringify({choices:[{delta:choice}]})+'\n\ndata: [DONE]\n\n')
      : Response.json({choices:[{message:choice}]});
  };
  const direct = await createAIClient();
  assert.deepEqual(await direct.invoke(messages,{max_tokens:16000}), {content:'ok'});
  process.env.AI_EXECUTION_MODE = 'worker';
  try {
    const worker = await createAIClient();
    await worker.invoke([{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,AA=='}}]}],{model:'legacy'});
    let answer = '';
    for await (const chunk of worker.stream(messages,{model:'legacy',max_tokens:512})) answer += chunk.content;
    assert.equal(answer, 'ok');
  } finally { process.env.AI_EXECUTION_MODE = 'direct'; }
  assert.equal(calls.length, 3);
  for (const init of calls) {
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer synthetic');
    const body = JSON.parse(String(init.body));
    assert.equal(body.model, 'deepseek-flash');
    assert.deepEqual(body.thinking, {type:'disabled'});
  }
  assert.equal(JSON.parse(String(calls[0].body)).max_tokens,16000);
  assert.equal(JSON.parse(String(calls[2].body)).max_tokens,512);
});

test('assistant keeps the same short budget in both modes', () => {
  for (const stream of [true,false]) {
    const settings = assistantSettings('legacy',stream);
    assert.equal(settings.history,6);
    assert.equal(settings.maxTokens,512);
  }
});

test('missing DeepSeek credentials cannot fall back to another key', async () => {
  process.env.DEEPSEEK_API_KEY = '';
  try { await assert.rejects(createAIClient(), AIConfigError); }
  finally { process.env.DEEPSEEK_API_KEY = 'synthetic'; }
});

test('stream errors omit provider bodies and reject incomplete answers', async () => {
  const client = await createAIClient();
  globalThis.fetch = async () => new Response('private upstream error', {status:401});
  await assert.rejects(client.stream(messages).next(), (e: Error) =>
    e.name === 'AIServiceError' && !e.message.includes('private'));
  globalThis.fetch = async () => new Response('data: {"choices":[{"finish_reason":"length"}]}\n\n');
  await assert.rejects(client.stream(messages).next(), {code:'AI_INVALID_RESPONSE'});
  globalThis.fetch = async () => new Response('');
  await assert.rejects(client.stream(messages).next(), {code:'AI_INVALID_RESPONSE'});
});

test('generation uses the requested type and a required numeric score', () => {
  for (const questionType of ['single_choice','multi_choice','judgment','fill_blank','short_answer','programming'] as const) {
    const prompt = buildQuestionGenPrompt({
      courseName:'course',knowledgePointName:'point',knowledgePointDescription:'',
      questionType,difficulty:'hard',count:1,
    });
    const [item] = JSON.parse(prompt.slice(prompt.indexOf('[{')));
    assert.equal(item.question_type,questionType);
    assert.equal(item.difficulty,'hard');
    assert.equal(item.default_score,10);
    assert.equal(item.options !== null,questionType.endsWith('_choice'));
    delete item.default_score;
    assert.throws(() => validateGeneratedQuestions([item],{question_type:questionType,difficulty:'hard',count:1}));
  }
});
