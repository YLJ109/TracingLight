import { NextRequest, NextResponse } from 'next/server';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { createSnapshot, listSnapshots, readSnapshot, restoreCopy, SnapshotIssue } from '@/services/snapshots';
import { getDb, saveDb } from '@/storage/database/db';
import { auditLog } from '@/storage/database/shared/schema';

let creating=false;
async function handle(request:NextRequest) {
  const {user,status}=await requireAuthWithStatus(request,'admin');
  if (!user) return NextResponse.json({error:'仅限管理员'},{status});
  const headers={'Cache-Control':'private, no-store'};
  try {
    if (request.method==='GET') return NextResponse.json({items:await listSnapshots()},{headers});
    const input=await request.json().catch(()=>null);
    const action=input?.action;
    if (!['backup','restore','download'].includes(action) || (action!=='backup' && typeof input?.id!=='string'))
      return NextResponse.json({error:'操作无效'},{status:400});
    if (creating) return NextResponse.json({error:'正在备份，请稍后重试'},{status:409});
    let id=input.id;
    if (action==='backup') {
      creating=true;
      try { id=await createSnapshot(); } finally { creating=false; }
    }
    const copy=action==='restore'?await restoreCopy(id):undefined;
    const bytes=action==='download'?await readSnapshot(id):undefined;
    getDb().insert(auditLog).values({operator_id:user.userId,operator_name:user.username,action,
      target_type:'snapshot',target_id:id,detail:copy??id}).run();
    saveDb();
    if (bytes) return new NextResponse(new Uint8Array(bytes),{headers:{...headers,
      'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+id+'.db"'}});
    return NextResponse.json({id,copy},{headers});
  } catch (error) {
    const message=error instanceof SnapshotIssue ? error.message :
      error instanceof SyntaxError ? '校验清单格式异常，请重新检查备份' :
      '操作未确认，请核对快照文件、目录权限和 Python 环境';
    return NextResponse.json({error:message},{status:409,headers});
  }
}
export {handle as GET,handle as POST};
