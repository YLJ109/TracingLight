// Explicit paid smoke test: node --import tsx tests/deepseek-live.cjs --live
// Standalone process only. No business DB, real accounts, uploaded work or mocked model.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomBytes } = require('node:crypto');
const { parseEnv } = require('node:util');
const jwt = require('jsonwebtoken');
const { NextRequest } = require('next/server');

let stage = 'setup';
let upstream = 0;
let calls = 0;
let streamCalls = 0;
const classroom = process.argv[3] === '--grade-class';
const batch = classroom || process.argv[3] === '--grade-batch';
const receipts = [];
const output = line => process.stdout.write(line + '\n');
const verify = (ok, label) => {
  if (!ok) {
    stage += '/' + label;
    throw new Error('Live check failed');
  }
};

async function post(route, body, role = 'teacher', expected = 200) {
  const userId = role === 'teacher' ? 1 : 3;
  const token = jwt.sign({ userId, role, token_version: 0 }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const request = new NextRequest('http://localhost/api/' + route, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const { POST } = require('../src/app/api/' + route + '/route.ts');
  const response = await POST(request, { params: Promise.resolve({ id: '1' }) });
  verify(response.status === expected, 'http-' + response.status);
  return response;
}

function syntheticData(db) {
  db.run(`
    INSERT INTO school(id,name) VALUES(1,'Synthetic');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'Synthetic');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'Synthetic');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'Synthetic');
    INSERT INTO user(id,username,real_name,role,class_id) VALUES
      (1,'demo-teacher','Demo teacher','teacher',NULL),(3,'demo-student','Demo student','student',1);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'数据结构',1,1);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'队列');
    INSERT INTO learning_material(id,course_id,teacher_id,title,type,content)
      VALUES(1,1,1,'队列','text','队列遵循先进先出原则，队尾入队，队首出队。');
    INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score,source)
      VALUES(1,1,1,'short_answer','easy','简述队列的访问规则。','先进先出，队尾入队，队首出队。',10,'manual');
    INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time)
      VALUES(1,1,1,'队列练习','[1]','published','2020-01-01','2099-01-01');
    INSERT INTO answer(id,assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at)
      VALUES(1,1,3,1,'队列先进先出，队列尾部插入，头部取出。',1,CURRENT_TIMESTAMP);
  `);
}

async function suite(db) {
  if (batch) {
    const { evaluateBatch } = require('./fixtures/grading-batch.cjs');
    return evaluateBatch(db, { receipts, verify, output, classroom });
  }
  const scalar = query => db.exec(query)[0]?.values[0][0];
  async function check(label, run) {
    const started = Date.now();
    stage = label;
    upstream = 0;
    const before = calls;
    await run();
    verify(calls > before && upstream === 200, 'provider');
    const usage = db.exec('SELECT model,input,output FROM model_usage ORDER BY id')[0]?.values || [];
    verify(usage.length === calls, 'usage-count');
    const recent = usage.slice(before);
    verify(recent.every(([model, input, generated]) =>
      model === 'deepseek-flash' && input > 0 && generated > 0), 'usage');
    const sum = n => recent.reduce((total, row) => total + row[n], 0);
    output(`${label} OK ${Date.now() - started}ms calls=${recent.length} input=${sum(1)} output=${sum(2)}`);
  }

  if (process.argv[3] === '--grade-fill-blank') {
    // Different wording forces the semantic grading branch for both fixtures.
    db.run(
      'INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score,source) VALUES(2,1,1,?,?,?,?,10,?)',
      ['fill_blank', 'easy', '普通队列按照什么顺序处理元素？只填写一种访问规则。', '先进先出', 'manual'],
    );
    const cases = [
      { id: 2, label: 'equivalent', answer: '最早进入的元素最先取出', reference: 10 },
      { id: 3, label: 'opposite', answer: '最后进入的元素最先取出', reference: 0 },
    ];
    for (const { id, label, answer, reference } of cases) {
      db.run('INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time) SELECT ?,course_id,teacher_id,title,?,status,start_time,end_time FROM assignment WHERE id=1', [id, '[2]']);
      db.run('INSERT INTO answer(assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at) VALUES(?,3,2,?,1,CURRENT_TIMESTAMP)', [id, answer]);
      await check('fill-blank-' + label, async () => {
        const response = await post('ai/grade', { assignment_id: id, student_id: 3, question_id: 2 });
        const { data } = await response.json();
        verify(data.total_score === reference, 'objective-score');
        verify(scalar("SELECT total_score FROM grading_task WHERE assignment_id=" + id + " AND student_id=3 AND status='completed'") === reference, 'saved-score');
        verify(scalar('SELECT grades_published FROM assignment WHERE id=' + id) === 0, 'premature-release');
        output(label + ' reference=' + reference + ' observed=' + data.total_score);
      });
    }
    return;
  }

  if (process.argv[3] === '--grade-rubric') {
    // Keep both reference rubrics and score tolerances fixed before calling the provider.
    db.run(
      'INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score,source) VALUES(2,1,1,?,?,?,?,10,?)',
      ['programming', 'easy',
        '使用 Python 编写 fifo_pair(items)，返回列表中最先入队的两个元素组成的新列表。少于两个时返回全部元素，不修改原列表。评分：返回前两个元素 5 分，正确处理短列表 3 分，不修改原列表 2 分。完全无关的实现得 0 分。',
        'def fifo_pair(items):\n    return items[:2]', 'manual'],
    );
    const samples = [
      { label: 'complete', answer: '先进先出，队尾入队，队首出队。', reference: 10 },
      { label: 'partial', answer: '先进先出。', reference: 5 },
      { label: 'incorrect', answer: '后进先出，从同一端插入和取出。', reference: 0 },
    ];
    const programming = [
      { label: 'complete', answer: 'def fifo_pair(items):\n    return items[:2]', reference: 10 },
      { label: 'partial', answer: 'def fifo_pair(items):\n    return [items[0], items[1]]', reference: 7 },
      { label: 'incorrect', answer: 'def fifo_pair(items):\n    return 42', reference: 0 },
    ];
    let assignmentId = 1;
    for (const { kind, questionId, cases } of [
      { kind: 'short-answer', questionId: 1, cases: samples },
      { kind: 'programming', questionId: 2, cases: programming },
    ]) {
      const scores = [];
      for (const { label, answer, reference } of cases) {
        // Each sample gets its own assignment and answer to avoid cached grading.
        const id = ++assignmentId;
        db.run('INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time) SELECT ?,course_id,teacher_id,title,?,status,start_time,end_time FROM assignment WHERE id=1', [id, JSON.stringify([questionId])]);
        db.run('INSERT INTO answer(assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at) VALUES(?,3,?,?,1,CURRENT_TIMESTAMP)', [id, questionId, answer]);
        await check('rubric-' + kind + '-' + label, async () => {
          const response = await post('ai/grade', { assignment_id: id, student_id: 3, question_id: questionId });
          const { data } = await response.json();
          const score = data.total_score;
          verify(Number.isFinite(score) && score >= 0 && score <= 10, 'bounded-score');
          verify(Math.abs(score - reference) <= 2, 'reference-tolerance');
          verify(scalar('SELECT total_score FROM grading_task WHERE assignment_id=' + id + ' AND student_id=3 AND status=\'completed\'') === score, 'saved-score');
          verify(scalar('SELECT grades_published FROM assignment WHERE id=' + id) === 0, 'premature-release');
          scores.push(score);
          output(kind + ' ' + label + ' reference=' + reference + ' observed=' + score);
        });
      }
      verify(scores[0] >= 8 && scores[2] <= 2 && scores[0] > scores[1] && scores[1] > scores[2], 'rubric-order');
    }
    return;
  }

  if (process.argv[3] === '--exam-review') {
    stage = 'exam-review';
    db.run(`
      INSERT INTO exam(id,course_id,teacher_id,title,start_at,question_ids,status,grades_published)
        VALUES(1,1,1,'Synthetic','2020-01-01','[1]','closed',1);
      INSERT INTO exam_enroll(id,exam_id,student_id) VALUES(1,1,3);
      INSERT INTO exam_attempt(id,exam_id,enroll_id,student_id,status,started_at,deadline)
        VALUES(1,1,1,3,'submitted','2020-01-01','2020-01-02');
      INSERT INTO exam_answer(id,attempt_id,exam_id,student_id,question_id,student_answer)
        VALUES(1,1,1,3,1,'synthetic');
      INSERT INTO exam_grading(exam_id,answer_id,student_id,question_id,knowledge_point_id,question_type,full_score,total_score,status)
        VALUES(1,1,3,1,1,'short_answer',10,4,'completed');`);
    const review = async () => (await (await post('student/exams/[id]/result', {}, 'student')).json()).advice;
    await check('exam-review', async () => {
      const first = await review();
      verify(typeof first==='string' && first.includes('队列'), 'topic');
      verify(await review()===first && calls===1, 'cache');
    });
    return;
  }
  await check('generate', async () => {
    const response = await post('ai/generate-questions', {
      course_id: 1, knowledge_point_id: 1, question_type: 'single_choice',
      difficulty: 'medium', count: 1, persist: true, custom_prompt: '队列入队与出队，解析简短。',
    });
    const { data } = await response.json();
    verify(data.persisted && data.generated.length === 1 && data.generated[0].options, 'structured');
    verify(scalar("SELECT count(*) FROM question WHERE source='ai' AND course_id=1") === 1, 'insert');
  });

  await check('grade', async () => {
    const response = await post('ai/grade', { assignment_id: 1, student_id: 3, question_id: 1 });
    const { data } = await response.json();
    verify(Number.isFinite(data.total_score) && data.total_score >= 0 && data.total_score <= 10, 'score');
    verify(scalar("SELECT total_score FROM grading_task WHERE assignment_id=1 AND student_id=3 AND status='completed'") === data.total_score, 'saved-score');
    verify(scalar('SELECT grades_published FROM assignment WHERE id=1') === 0, 'premature-release');
  });

  await check('assistant', async () => {
    const { readAssistantStream } = require('../src/lib/ai/assistant-stream.ts');
    const response = await post('ai/assistant/stream', { message: '队列的访问顺序是什么？用一句话说明。' }, 'student');
    let text = '';
    const state = await readAssistantStream(response.body, chunk => { text += chunk; });
    verify(streamCalls === 1 && !state.error && state.gotDelta && state.sessionId, 'sse');
    verify(/先进先出|FIFO/i.test(text) && text.includes('/student/learn?material_id=1'), 'evidence');
    verify(scalar("SELECT content FROM qa_message WHERE role='assistant'") === text, 'history');
  });

  stage = 'teacher-release';
  const before = calls;
  await post('ai/report', { class_id: 1 }, 'teacher', 409);
  verify(calls === before, 'unreleased-report');
  await post('teacher/assignments/[id]/publish-grades', {});
  await check('report', async () => {
    const { summary, report } = await (await post('ai/report', { class_id: 1 })).json();
    verify(summary.length === 1 && summary[0].participants === 1 && summary[0].possible === 10, 'summary');
    verify(report.length > 20 && /建议|教学|授课/.test(report), 'report');
  });
}

async function main() {
  verify((process.argv.length === 3 || (process.argv.length === 4 && (batch || ['--exam-review', '--grade-rubric', '--grade-fill-blank'].includes(process.argv[3])))) && process.argv[2] === '--live', 'requires-explicit-paid-opt-in');
  const config = parseEnv(fs.readFileSync(path.join(__dirname, '..', '.env.deepseek.local'), 'utf8'));
  verify(config.AI_PROVIDER === 'deepseek' && config.DEEPSEEK_API_KEY?.trim(), 'local-config');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-deepseek-live-'));
  const fetchReal = globalThis.fetch;
  let close;
  try {
    Object.assign(process.env, {
      DATABASE_PATH: path.join(folder, 'synthetic.db'), TRACINGLIGHT_SQLITE_DRIVER: 'sqljs',
      JWT_SECRET: randomBytes(32).toString('hex'), TL_EMBEDDING_MODE: 'off',
      AI_PROVIDER: 'deepseek', DEEPSEEK_API_KEY: config.DEEPSEEK_API_KEY.trim(),
      AI_EXECUTION_MODE: 'direct', ZHIPU_API_KEY: '',
    });
    globalThis.fetch = async (url, init) => {
      verify(url === 'https://api.deepseek.com/chat/completions' && init?.method === 'POST', 'destination');
      const body = JSON.parse(init.body);
      verify(body.model === 'deepseek-flash' && body.thinking?.type === 'disabled', 'model');
      if (process.argv[3] === '--exam-review') verify(calls===0 && body.max_tokens<=320, 'review-budget');
      if (process.argv[3] === '--grade-fill-blank') verify(calls < 2, 'fill-blank-budget');
      verify(calls < (classroom ? 66 : batch ? 28 : 6) && body.max_tokens <= 4096, 'budget');
      if (body.stream) {
        verify(body.max_tokens <= 512 && body.stream_options?.include_usage, 'stream-budget');
        streamCalls++;
      }
      calls++;
      const started=Date.now();
      const response = await fetchReal(url, { ...init, redirect: 'error' });
      upstream = response.status;
      if (batch) {
        const data = response.ok ? await response.clone().json().catch(()=>null) : null;
        const usage = data?.usage;
        receipts.push({status:response.status, ms:Date.now()-started, hit:usage?.prompt_cache_hit_tokens,
          miss:usage?.prompt_cache_miss_tokens, input:usage?.prompt_tokens, output:usage?.completion_tokens});
      }
      return response;
    };
    const { initDb, getSqlite, closeDb } = require('../src/storage/database/db.ts');
    await initDb();
    close = closeDb;
    const db = getSqlite();
    syntheticData(db);
    await suite(db);
  } finally {
    globalThis.fetch = fetchReal;
    try { close?.(); } finally { fs.rmSync(folder, { recursive: true, force: true }); }
  }
}

if (require.main === module) {
  // Route diagnostics may include third-party error details. Only emit the allowlisted metrics above.
  console.log = console.info = console.warn = console.error = () => {};
  main().catch(() => {
    output(`FAIL ${stage} provider_status=${upstream} calls=${calls}`);
    process.exitCode = 1;
  });
}
