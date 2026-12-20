'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { PageFrame, Toolbar, Pager } from '@/components/ui/workspace';
import { AsyncState } from '@/components/ui/async-state';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { apiPost } from '@/lib/api-fetch';
import { ConfirmAction } from '@/features/admin/confirm-action';
import { Panel } from '@/features/admin/panel';
import { toast } from 'sonner';
import { DatabaseBackup, Download } from 'lucide-react';

const url='/api/admin/snapshots';
type Action='backup'|'download'|'restore';
export default function AdminBackup() {
  const uiText=useUiText();
  const {data,error,refresh}=useWorkspaceData<{items:string[]}>(url);
  const [busy,setBusy]=useState<Action>();
  const [target,setTarget]=useState('');
  const [failure,setFailure]=useState('');
  const [copy,setCopy]=useState('');
  const [page,setPage]=useState(1);
  const items=data?.items??[];
  const current=Math.min(page,Math.ceil(items.length/10)||1);

  async function run(action:Action,id?:string) {
    if (busy) return;
    setBusy(action);
    setTarget('');
    setFailure('');
    setCopy('');
    try {
      const response=await apiPost(url,{action,id});
      if (!response.ok) {
        setFailure((id?id+' · ':'')+((await response.json()).error||'操作失败'));
        return;
      }
      if (action==='download') {
        const link=document.createElement('a');
        const objectUrl=URL.createObjectURL(await response.blob());
        link.href=objectUrl;
        link.download=id+'.db';
        link.click();
        setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);
      } else if(action==='restore') setCopy((await response.json()).copy);
      else {
        const created=await response.json();
        if (!created.id) {setFailure('快照编号未确认，请刷新核对');return;}
        setPage(1);
        toast.success(localMessage('快照已通过完整性和外键检查'));
      }
    } catch {setFailure('连接失败，请刷新核对结果');}
    finally {await refresh();setBusy(undefined);}
  }
  return <PageFrame>
    <Toolbar>
      <p className="text-sm text-muted-foreground"><UiLabel>新快照包含数据库和上传文件。请妥善保管备份目录。</UiLabel></p>
      <Button className="ml-auto" disabled={!!busy} onClick={()=>run('backup')}><DatabaseBackup/><UiLabel>{busy==='backup'?'创建中…':'创建快照'}</UiLabel></Button>
    </Toolbar>
    {busy && busy!=='backup' && <p role="status" className="text-sm"><UiLabel>正在校验快照…</UiLabel></p>}
    {failure && <p role="alert" className="break-all rounded-lg border border-destructive/40 p-3 text-sm text-destructive"><UiLabel>{failure}</UiLabel></p>}
    {copy && <p role="status" className="break-all rounded-xl border bg-card p-4 text-sm"><UiLabel>副本已写入备份目录</UiLabel> <code>{copy}</code><UiLabel>。验证后再修改 DATABASE_PATH 并重启，当前库未切换。</UiLabel></p>}
    {error?<AsyncState state="error" error={uiText(error)} onRetry={refresh}/>:!data?<AsyncState state="loading"/>:
      <Panel title={uiText("数据库快照")} icon="archive" aside="下载和恢复前自动校验">
        {!items.length?<AsyncState state="empty" minHeight="min-h-60" emptyTitle="还没有快照" emptyDescription="创建首份快照后，可在此下载或恢复到独立副本。"/>:
          <ul className="divide-y">{items.slice((current-1)*10,current*10).map(id=><li key={id} className="flex flex-wrap items-center gap-2 px-4 py-3">
            <code className="mr-auto break-all text-sm">{id}</code>
            <Button variant="outline" disabled={!!busy} onClick={()=>run('download',id)}><Download/><UiLabel>校验并下载</UiLabel><span aria-hidden="true" className="text-xs text-muted-foreground">DB</span></Button>
            <Button variant="outline" disabled={!!busy} onClick={()=>setTarget(id)}><UiLabel>恢复到新库</UiLabel></Button>
          </li>)}</ul>}
      </Panel>}
    {!error && !!items.length && <Pager page={current} size={10} total={items.length} onChange={setPage}/>}
    {target && <ConfirmAction title={uiText("恢复到独立副本")} action="确认恢复" busy={!!busy}
      onClose={()=>setTarget('')} onConfirm={()=>run('restore',target)}>
      <UiLabel>将校验</UiLabel> {target} <UiLabel>并在备份目录创建新库。当前数据库继续运行。</UiLabel>
    </ConfirmAction>}
  </PageFrame>;
}
