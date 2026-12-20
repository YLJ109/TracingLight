import { parseArgs } from 'node:util';
import { initialize } from './initialize';
import { campus, resources } from './demo/campus';
import { curriculum } from './demo/curriculum';
import { assessments } from './demo/assessments';
import { questionBank } from './demo/bank';
import { verify } from './demo/verify';
import { context } from './demo/context';
import { progress } from './demo/progress';
import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'node:crypto';
import { parse } from 'dotenv';
import { getDb } from './db';
import { exam } from './shared/schema';

function loadSettings() {
  const file = path.resolve('.env');
  const exists = fs.existsSync(file);
  let text = fs.readFileSync(exists ? file : '.env.example', 'utf8');
  const key = parse(text).JWT_SECRET;
  if (!key || key === 'change_this_to_a_random_secret_string') {
    const entry = 'JWT_SECRET=' + randomBytes(32).toString('hex');
    const pattern = /^[ \t]*(?:export[ \t]+)?JWT_SECRET[ \t]*=.*$/m;
    text = pattern.test(text) ? text.replace(pattern, entry) : text + '\n' + entry + '\n';
    if (parse(text).JWT_SECRET !== entry.slice(11)) throw new Error('请检查 .env 中重复的 JWT_SECRET');
    fs.writeFileSync(file, text, { flag: exists ? 'w' : 'wx', mode: 0o600 });
  }
  for (const [k, v] of Object.entries(parse(text))) process.env[k] ??= v;
  if ((process.env.JWT_SECRET?.trim().length ?? 0) < 32) throw new Error('JWT_SECRET 至少需要 32 位');
}

async function main() {
  const { values, tokens } = parseArgs({ tokens:true, options:{
    output:{type:'string'}, seed:{type:'string'}, 'if-missing':{type:'boolean'}, 'env-only':{type:'boolean'}, fresh:{type:'boolean'}, scenarios:{type:'boolean'}, 'desktop-standard':{type:'boolean'},
  }});
  if (tokens.length !== Object.keys(values).length || (values.fresh && values.output !== undefined) ||
      (values.output !== undefined && (!values.output.trim() || values.output.startsWith('-')))) {
    throw Error('用法：pnpm seed [--output 新库路径 | --fresh] [--scenarios] [--seed 随机编号] [--if-missing] [--env-only]');
  }
  if (!values['env-only']) loadSettings();
  else if ((process.env.JWT_SECRET?.trim().length ?? 0) < 32) throw new Error('JWT_SECRET 至少需要 32 位');
  const ctx = context(values.seed || randomBytes(16).toString('hex'));
  const scenarios = values.scenarios ?? false;
  const name = scenarios ? 'scenarios' : 'demo';
  const target = values.output ?? (values.fresh || scenarios ? 'data/' + name + '-' + ctx.date(0) + '-' + ctx.now + '.db'
    : process.env.DATABASE_PATH || 'data/tracinglight.db');
  await initialize(target, async () => {
    campus(ctx);
    const topics = curriculum(ctx.at(-25,'08:00'));
    const bank = questionBank(topics, ctx.at(-20,'08:00'));
    const tasks = assessments(ctx,bank,topics);
    progress(ctx,tasks,bank);
    resources(ctx);
    if (scenarios) {
      const { addScenarios } = await import('./demo/scenarios');
      addScenarios(ctx);
    }
    const counts = verify(ctx,scenarios);
    if (values['desktop-standard']) {
      const { sql } = await import('drizzle-orm');
      getDb().update(exam).set({proctor_config:sql`json_set(${exam.proctor_config}, '$.allow_camera_skip', json('false'))`}).run();
    }
    console.log('北京时间 %s，%d 道题，%d 份作业，%d 场考试',ctx.date(0),bank.length,counts.tasks,counts.exams);
  }, values['if-missing']);
}

main().catch(error => {
  // 不把 Drizzle 的 SQL 参数（可能包含密码散列和答卷）写到终端。
  const reason = error instanceof Error ? error.message.split('\n')[0] : '';
  console.error('初始化失败', /insert|params:|failed query/i.test(reason) ? '检查题库、表结构和外键约束' : reason.slice(0,160));
  process.exitCode = 1;
});
