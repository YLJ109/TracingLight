import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { readdir, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/storage/database/db';
import { exam, examAttempt, examEnroll } from '@/storage/database/shared/schema';

const root = resolve('data/cache/exam-captures');
const ttl = 24 * 60 * 60 * 1000;
const interval = 55_000; // 允许每分钟请求有少量传输抖动
const limit = 400 * 1024;
const validName = /^(\d{13})\.enc$/;

export function captureScope(examId:number, attemptId:number, actor:{userId:number;role:string}) {
  if (![examId,attemptId].every(id=>Number.isSafeInteger(id)&&id>0)) return null;
  const row = getDb().select({owner:exam.teacher_id, config:exam.proctor_config, status:exam.status,
    start:exam.start_at, attempt:examAttempt, allowed:examEnroll.allow, enrollment:examEnroll.enroll_status,
  }).from(examAttempt).innerJoin(exam,eq(exam.id,examAttempt.exam_id))
    .innerJoin(examEnroll,and(eq(examEnroll.id,examAttempt.enroll_id),eq(examEnroll.exam_id,examId),
      eq(examEnroll.student_id,examAttempt.student_id)))
    .where(and(eq(exam.id,examId),eq(examAttempt.id,attemptId))).get();
  if (!row || (row.config as {capture_enabled?:boolean}|null)?.capture_enabled!==true) return null;
  const a = row.attempt;
  if (actor.role==='teacher') {
    if (row.owner!==actor.userId) return null;
  } else if (actor.role!=='student' || a.student_id!==actor.userId || !row.allowed || row.enrollment==='absent' ||
    a.status!=='in_progress' || row.status==='closed' || row.status==='draft' ||
    !(Date.parse(row.start)<=Date.now() && Date.parse(a.deadline)>Date.now())) return null;
  const secret=process.env.JWT_SECRET;
  if(!secret)throw new Error('Missing signing key');
  const identity=JSON.stringify([resolve(process.env.DATABASE_PATH||'data/tracinglight.db'),examId,attemptId,a.student_id,a.started_at]);
  const key=createHmac('sha256',secret).update('exam-capture-v1:'+identity).digest();
  const dir=join(root,createHmac('sha256',key).update('directory').digest('hex'));
  return {dir,key};
}

type Scope=NonNullable<ReturnType<typeof captureScope>>;
export function captureTimes({dir}:Scope) {
  if (!existsSync(dir)) return [];
  const now=Date.now();
  return readdirSync(dir).filter(name=>validName.test(name)).map(name=>Number(name.slice(0,13)))
    .filter(at=>at>now-ttl && at<=now).sort((a,b)=>b-a);
}

export async function readCaptureRequest(request:Request) {
  if (request.headers.get('content-type')!=='image/jpeg') return null;
  if (Number(request.headers.get('content-length'))>limit) return null;
  const reader=request.body?.getReader();
  if (!reader) return null;
  const chunks:Uint8Array[]=[];
  let bytes=0;
  for (;;) {
    const {done,value}=await reader.read();
    if (done) break;
    bytes+=value.byteLength;
    if (bytes>limit) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const input=Buffer.concat(chunks);
  if (input.length<4 || input.readUInt16BE()!==0xffd8 || input.readUInt16BE(input.length-2)!==0xffd9) return null;
  // 解码再编码，删除元数据和多余内容，拒绝超大像素图。
  const {default:sharp}=await import('sharp');
  try {
    const image=sharp(input,{limitInputPixels:4096*2160,failOn:'warning'});
    if ((await image.metadata()).format!=='jpeg') return null;
    return await image.resize({width:1600,height:1200,fit:'inside',withoutEnlargement:true}).jpeg({quality:78}).toBuffer();
  } catch { return null; }
}

export function tooSoon(scope:Scope) {
  return Date.now()-(captureTimes(scope)[0]??0)<interval;
}

export function storeCapture(scope:Scope, jpeg:Buffer) {
  // 单写服务内检查和写入之间不让出事件循环，防止并发重复上传。
  if (tooSoon(scope)) return null;
  const at=Date.now();
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',scope.key,iv);
  cipher.setAAD(Buffer.from(String(at)));
  const body=Buffer.concat([cipher.update(jpeg),cipher.final()]);
  mkdirSync(scope.dir,{recursive:true,mode:0o700});
  writeFileSync(join(scope.dir,at+'.enc'),Buffer.concat([iv,cipher.getAuthTag(),body]),{flag:'wx',mode:0o600});
  return at;
}

export function readCapture(scope:Scope, at:number) {
  if (!Number.isSafeInteger(at) || !captureTimes(scope).includes(at)) return null;
  const blob=readFileSync(join(scope.dir,at+'.enc'));
  const decipher=createDecipheriv('aes-256-gcm',scope.key,blob.subarray(0,12));
  decipher.setAAD(Buffer.from(String(at)));
  decipher.setAuthTag(blob.subarray(12,28));
  return new Uint8Array(Buffer.concat([decipher.update(blob.subarray(28)),decipher.final()]));
}

export async function cleanupExamCaptures() {
  if (!existsSync(root)) return;
  const cutoff=Date.now()-ttl;
  for (const folder of await readdir(root,{withFileTypes:true})) {
    if (!folder.isDirectory() || !/^[a-f0-9]{64}$/.test(folder.name)) continue;
    const dir=join(root,folder.name);
    for (const item of await readdir(dir,{withFileTypes:true})) {
      const found=validName.exec(item.name);
      if (item.isFile() && found && Number(found[1])<=cutoff) await unlink(join(dir,item.name));
    }
  }
}
