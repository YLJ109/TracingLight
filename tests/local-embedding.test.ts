import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { combineRanks, type CourseSource } from '../src/lib/ai/course-retrieval';
import { localEmbeddings } from '../src/lib/ai/local-embedding';

const corpus: CourseSource[] = [
  '队列是一种先进先出的线性表', '栈是一种后进先出的线性表',
  '递归函数直接或间接地调用自身', '二叉树每个结点最多有两个孩子',
].map((text,id) => ({id, text, kind:'课件', title:'', course:1, review:false}));

test('real MiniLM retrieves a paraphrase and reindexes only changed passages', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'tl-vector-'));
  process.env.TL_EMBEDDING_CACHE = join(folder,'vectors.sqlite');
  t.after(() => rmSync(folder,{recursive:true,force:true}));
  const query = '哪种数据结构像排队买票一样先来的人先走？';
  assert.equal(combineRanks(query,corpus,[]).length,0);
  const result = await localEmbeddings(query,corpus);
  assert.ok(result, 'Install the local embedding runtime and configure the model path');
  assert.equal(result.dimensions,384);
  assert.equal(result.indexed,4);
  assert.equal(combineRanks(query,corpus,result.hits)[0]?.source.id,0);
  const exact = '后进先出怎么实现？';
  const warm = await localEmbeddings(exact,corpus);
  assert.ok(warm);
  assert.equal(warm.indexed,0);
  assert.equal(combineRanks(exact,corpus,warm.hits)[0]?.source.id,1);
  const changed = await localEmbeddings(query,[...corpus.slice(0,3),{...corpus[3],text:'二叉树遍历'}]);
  assert.equal(changed?.indexed,1);
});

test('missing local model leaves lexical search available', async () => {
  const old = process.env.TL_EMBEDDING_DIR;
  process.env.TL_EMBEDDING_DIR = join(tmpdir(),'tl-no-such-model-dir');
  const results = await localEmbeddings('后进先出',corpus);
  if (old === undefined) delete process.env.TL_EMBEDDING_DIR;
  else process.env.TL_EMBEDDING_DIR = old;
  assert.equal(results,null);
  assert.equal(combineRanks('后进先出',corpus,[])[0].source.id,1);
});

test('both answer routes use real local vectors and only the current class corpus', async t => {
  const { initDb, getSqlite, closeDb } = await import('../src/storage/database/db');
  const { NextRequest } = await import('next/server');
  const { default: jwt } = await import('jsonwebtoken');
  const { randomUUID } = await import('node:crypto');
  const { POST: plain } = await import('../src/app/api/ai/assistant/route');
  const { POST: stream } = await import('../src/app/api/ai/assistant/stream/route');
  const folder = mkdtempSync(join(tmpdir(), 'tl-hybrid-'));
  process.env.DATABASE_PATH = join(folder,'test.db');
  process.env.TRACINGLIGHT_SQLITE_DRIVER = 'sqljs';
  process.env.TL_EMBEDDING_CACHE = join(folder,'vectors.sqlite');
  process.env.JWT_SECRET = randomUUID();
  process.env.AI_EXECUTION_MODE = 'direct';
  process.env.ZHIPU_API_KEY = 'synthetic-test-key';
  await initDb();
  t.after(() => { closeDb(); rmSync(folder,{recursive:true,force:true}); });
  getSqlite().run(`
    INSERT INTO school(id,name) VALUES(1,'Synthetic');
    INSERT INTO college(id,school_id,name) VALUES(1,1,'Synthetic');
    INSERT INTO major(id,college_id,name) VALUES(1,1,'Synthetic');
    INSERT INTO class(id,major_id,name) VALUES(1,1,'A'),(2,1,'B');
    INSERT INTO user(id,username,real_name,role,class_id) VALUES(1,'t','t','teacher',NULL),(2,'s','s','student',1);
    INSERT INTO course(id,name,teacher_id,class_id) VALUES(1,'A',1,1),(2,'B',1,2);
    INSERT INTO learning_material(id,course_id,teacher_id,title,type,content) VALUES
      (1,1,1,'队列','document','队列是一种先进先出的线性表'),
      (2,2,1,'归并排序','document','other-class-material');`);
  const inputs: string[] = [];
  t.mock.method(globalThis,'fetch', async (_url:unknown, options:RequestInit) => {
    const body = JSON.parse(String(options.body));
    inputs.push(body.messages[0].content);
    return body.stream ? new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n')
      : Response.json({choices:[{message:{content:'OK'},finish_reason:'stop'}]});
  });
  for (const post of [plain,stream]) {
    const res = await post(new NextRequest('http://localhost/', {
      method:'POST', headers:{ Authorization:'Bearer '+jwt.sign({userId:2,role:'student'},process.env.JWT_SECRET) },
      body: JSON.stringify({message:'队列与归并排序'}),
    }));
    assert.equal(res.headers.get('X-Course-Retrieval'),'hybrid');
    const answer = await res.text();
    assert.match(answer,/material_id=1/);
    assert.doesNotMatch(answer,/material_id=2/);
  }
  assert.equal(inputs.length,2);
  for (const prompt of inputs) {
    assert.match(prompt,/先进先出/);
    assert.doesNotMatch(prompt,/other-class-material/);
  }
});
