import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { CourseSource } from './course-retrieval';

const result = z.object({
  dimensions: z.literal(384), indexed: z.number().int().nonnegative(),
  hits: z.array(z.object({ index:z.number().int().nonnegative(), offset:z.number().int().nonnegative(),
    score:z.number().min(-1.001).max(1.001) })).max(10),
});

let busy = false;

export async function localEmbeddings(message:string, sources:CourseSource[], signal?:AbortSignal) {
  if (busy || !sources.length || !message.trim() || signal?.aborted || process.env.TL_EMBEDDING_MODE === 'off') return null;
  const base = path.resolve(process.cwd(), 'services/embedding');
  const config = path.join(base,'model.local');
  const python = process.env.TL_EMBEDDING_PYTHON || path.resolve('.venv',process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  if (!existsSync(python)) return null;
  busy = true;
  try {
    const dir = process.env.TL_EMBEDDING_DIR || (existsSync(config) && readFileSync(config,'utf8').trim());
    if (!dir || !existsSync(path.join(dir,'tokenizer.json'))) return null;
    const cache = process.env.TL_EMBEDDING_CACHE || path.resolve('data/cache/embedding/vectors.sqlite');
    const input = JSON.stringify({ query:message, documents:sources.map(s => ({title:s.title,text:s.text})) });
    if (Buffer.byteLength(input) > 8*1024*1024) return null;
    const output = await new Promise<string>((resolve,reject) => {
      const timeout = AbortSignal.timeout(12000);
      const child = spawn(python, ['-B','-X','utf8',path.join(base,'search.py'),dir,cache], {
        windowsHide:true, stdio:['pipe','pipe','ignore'], signal:signal ? AbortSignal.any([timeout,signal]) : timeout,
      });
      let data = '';
      child.stdout.setEncoding('utf8').on('data', chunk => { data += chunk; });
      child.on('error',reject);
      child.stdin.on('error',reject);
      child.on('close',code => code === 0 ? resolve(data) : reject(new Error('Embedding unavailable')));
      child.stdin.end(input);
    });
    const parsed = result.parse(JSON.parse(output));
    if (parsed.hits.some(h => h.index >= sources.length)) return null;
    return parsed;
  } catch {
    return null;
  } finally {
    busy = false;
  }
}
