import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs, existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { saveDb } from '@/storage/database/db';

const exec=promisify(execFile);
function python() {
  const local=path.resolve(process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python');
  return existsSync(local)?local:process.platform==='win32'?'python':'python3';
}
async function directory() {
  const root=path.resolve(process.env.TRACINGLIGHT_BACKUP_DIR||'data/backups');
  const base=path.parse(root).root;
  const parts=root.slice(base.length).split(path.sep);
  if (parts.some(part=>part.toLowerCase()==='public' || /[. ]$/.test(part)))
    throw new SnapshotIssue('请将备份目录设在公开目录之外');
  let current=base;
  for(const part of parts) {
    current=path.join(current,part);
    const info=await fs.lstat(current).catch((error:NodeJS.ErrnoException)=>{
      if(error.code==='ENOENT') return null;
      throw error;
    });
    if (!info) break;
    if(info.isSymbolicLink() || !info.isDirectory())
      throw new SnapshotIssue('备份目录不能包含链接或普通文件');
  }
  return root;
}
const valid=/^snapshot-\d{8}T\d{12}Z$/;
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');

export async function listSnapshots() {
  const root=await directory();
  if (!existsSync(root)) return [];
  const entries=await fs.readdir(root,{withFileTypes:true});
  return entries.filter(e=>valid.test(e.name)&&e.isDirectory()&&!e.isSymbolicLink()&&existsSync(path.join(root,e.name,'manifest.json')))
    .map(e=>e.name).sort().reverse();
}

export class SnapshotIssue extends Error {}

async function inspectSnapshot(id:string) {
  if (!valid.test(id)) throw new SnapshotIssue('快照编号无效，请刷新快照列表');
  const root=await fs.realpath(await directory());
  const folder=path.join(root,id);
  const file=path.join(folder,'tracinglight.db');
  const manifest=path.join(folder,'manifest.json');
  for (const item of [folder,file,manifest]) {
    if (await fs.realpath(item)!==item) throw new SnapshotIssue('快照路径异常，请核对备份目录');
  }
  const report=JSON.parse(await fs.readFile(manifest,'utf8'));
  const bytes=await fs.readFile(file);
  if (report.integrity?.length!==1 || report.integrity[0]!=='ok' || report.foreign_key_violations!==0)
    throw new SnapshotIssue('快照未通过完整性或外键检查，请改用其他快照');
  if (digest(bytes)!==report.backup_sha256)
    throw new SnapshotIssue('快照校验值与清单不符，请改用其他快照');
  const filesHash=report.files_sha256;
  if (filesHash!==undefined && (typeof filesHash!=='string'||!/^[a-f0-9]{64}$/.test(filesHash)))
    throw new SnapshotIssue('附件快照校验值无效');
  return {bytes,folder,filesHash:filesHash as string|undefined};
}

export async function readSnapshot(id:string) {
  return (await inspectSnapshot(id)).bytes;
}

export async function createSnapshot() {
  await directory();
  saveDb();
  const {stdout}=await exec(python(),['-B','services/maintenance/backup.py','--with-files'],
    {windowsHide:true,timeout:60000,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
  const id=path.basename(path.dirname(JSON.parse(stdout).backup));
  await readSnapshot(id);
  return id;
}

export async function restoreCopy(id:string) {
  const {bytes,folder,filesHash}=await inspectSnapshot(id);
  const name='restored-'+randomUUID()+'.db';
  const root=await directory();
  const target=path.join(root,name);
  await fs.writeFile(target,bytes,{flag:'wx',mode:0o600,flush:true});
  try {
    if (digest(await fs.readFile(target))!==digest(bytes)) throw new SnapshotIssue('副本校验失败，请勿切换数据库');
    if (filesHash) await exec(python(),['-B','services/maintenance/upload_snapshot.py','restore',
      '--snapshot',path.join(folder,'files'),'--sha256',filesHash,'--output',path.join(root,name.replace(/\.db$/,'.files'))],
      {windowsHide:true,timeout:60000,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
  } catch (error) {
    await fs.unlink(target);
    throw error;
  }
  return name;
}
