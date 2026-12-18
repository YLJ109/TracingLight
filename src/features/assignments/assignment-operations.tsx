'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BellRing, Copy, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ChoiceField } from '@/components/ui/workspace';
import { Dialog, DialogContent, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api-fetch';

interface Work { id:number; course_id:number; title:string; phase:string; status:string; start_time:string; end_time:string }
interface Point {id:number; name:string}
interface Preview {
  options:(Point & {className:string})[];
  source:Point[];
  points:(Point & {courseId:number})[];
  pending:number; count:number;
}
type Mode = 'copy'|'remind'|'publish';
const heading = { copy:'复制作业', remind:'催交未交学生', publish:'发布草稿' };
const confirm = { copy:'保存为草稿', remind:'发送提醒', publish:'确认发布作业' };

export function AssignmentOperations({work,canRemind,onPublished}:{
  work:Work; canRemind:boolean; onPublished:()=>void;
}) {
  const [mode,setMode] = useState<Mode|null>(null);
  return <>
    <Button variant="outline" onClick={()=>setMode('copy')}><Copy/><UiLabel>复制作业</UiLabel></Button>
    {work.status==='draft' ? <Button onClick={()=>setMode('publish')}><Send/><UiLabel>发布草稿</UiLabel></Button>
      : work.phase==='published' && canRemind &&
        <Button variant="outline" onClick={()=>setMode('remind')}><BellRing/><UiLabel>催交未交学生</UiLabel></Button>}
    {mode && <OperationDialog work={work} mode={mode} close={()=>setMode(null)} onPublished={onPublished}/>}
  </>;
}

function OperationDialog({work,mode,close,onPublished}:{
  work:Work; mode:Mode; close:()=>void; onPublished:()=>void;
}) {
  const uiText=useUiText();
  const router = useRouter();
  const url = '/api/teacher/assignments/'+work.id+'/operations';
  const [preview,setPreview] = useState<Preview>();
  const [title,setTitle] = useState(mode==='copy' ? work.title.slice(0,145)+'（副本）' : work.title);
  const [target,setTarget] = useState('');
  const [mapping,setMapping] = useState<Record<string,number>>({});
  const [start,setStart] = useState('');
  const [end,setEnd] = useState('');
  const [error,setError] = useState('');
  const [retry,setRetry] = useState(0);
  const [busy,setBusy] = useState(false);
  const requestId = useRef('');
  const sending = useRef(false);
  useEffect(()=>{
    if (mode==='publish') return;
    const controller = new AbortController();
    setError('');
    apiFetch(url+'?mode='+mode,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])})
      .then(async response=>{
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) return setError(result.error || '加载失败');
        setPreview(result);
        if (mode==='copy' && result.options.some((o:Point)=>o.id===work.course_id)) setTarget(String(work.course_id));
      }).catch(()=>{if(!controller.signal.aborted) setError('读取失败，请重试');});
    return ()=>controller.abort();
  },[mode,url,retry,work.course_id]);

  const cross = mode==='copy' && !!target && Number(target)!==work.course_id;
  const choices = mode==='copy' ? preview?.points.filter(p=>p.courseId===Number(target))
    .map(p=>({label:p.name,value:String(p.id)})) ?? [] : [];
  const ready = mode==='remind' ? !!preview?.count : !!title.trim() && (mode==='publish'
    ? !!start && !!end && start<end : !!preview && !!target && (!cross || preview.source.every(p=>mapping[p.id])));

  async function submit() {
    if (!ready || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID();
      const body = mode==='remind' ? {action:mode} : mode==='copy' ?
        {action:mode,title,target:Number(target),mapping,requestId:requestId.current} :
        {action:mode,title,start:new Date(start).toISOString(),end:new Date(end).toISOString()};
      const response = await apiFetch(url,{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
      const result = await response.json();
      if (!response.ok) return setError(result.error || '操作失败');
      close();
      if (mode==='remind') toast.success(localMessage(result.count?'已提醒 '+result.count+' 名学生':'无需重复提醒'));
      if (mode==='copy') {
        toast.success(localMessage('已保存草稿，尚未通知学生'));
        router.push('/teacher/assignments/'+result.id);
      }
      if (mode==='publish') {
        toast.success(localMessage('作业已发布'));
        onPublished();
      }
    } catch {
      setError('操作结果未确认，请先核对作业状态');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const field = 'w-full min-w-0 max-sm:min-h-11 [&_[data-slot=select-value]]:truncate';
  return <Dialog open onOpenChange={open=>{if(!open && !busy) close();}}>
    <DialogContent aria-describedby={undefined} showCloseButton={!busy} className="flex max-h-[88dvh] flex-col overflow-hidden">
      <DialogTitle>{heading[mode]}</DialogTitle>
      <div className="min-h-0 space-y-3 overflow-y-auto px-1 py-1 text-sm">
        {mode!=='publish' && !preview && !error && <p role="status"><UiLabel>正在核对作业…</UiLabel></p>}
        {mode==='remind' && preview && <>
          <p className="break-words font-medium">{work.title}</p>
          <p><UiLabel>当前</UiLabel> {preview.pending} <UiLabel>人未交，将通过站内消息提醒</UiLabel> {preview.count} <UiLabel>人。</UiLabel></p>
          <p className="text-muted-foreground"><UiLabel>每人每份作业 24 小时内只提醒一次，发送前会再次核对提交状态。</UiLabel></p>
        </>}
        {mode!=='remind' && <label className="grid gap-2"><UiLabel>作业名称</UiLabel><Input value={title} maxLength={150} onChange={e=>setTitle(e.target.value)}/></label>}
        {mode==='copy' && preview && <>
          <div className="grid min-w-0 gap-2"><UiLabel>目标课程</UiLabel>
            <ChoiceField label={uiText("目标课程")} className={field} value={target} onChange={id=>{setTarget(id);setMapping({});}}
              options={preview.options.map(o=>({label:o.name+' · '+o.className,value:String(o.id)}))}/>
          </div>
          {!preview.options.length && <p role="alert"><UiLabel>没有已上架且关联班级的课程</UiLabel></p>}
          {cross && <p className="text-muted-foreground"><UiLabel>题目将独立复制到目标题库。请逐项选择对应知识点。</UiLabel></p>}
          {cross && (!choices.length ? <p role="alert"><UiLabel>请先在目标课程添加知识点</UiLabel></p> :
            preview.source.map(point=><div key={point.id} className="grid min-w-0 gap-1">
              <span className="break-words">{point.name}</span>
              <ChoiceField className={field} label={uiText('对应知识点 · '+point.name)} value={String(mapping[point.id]??'')}
                options={choices} onChange={v=>setMapping(prev=>({...prev,[point.id]:Number(v)}))}/>
            </div>))}
          <p className="text-muted-foreground"><UiLabel>保留题目、分值和作业设置，不复制答卷和成绩。发布时另选时间。</UiLabel></p>
        </>}
        {mode==='publish' && <>
          <label className="grid gap-1"><UiLabel>开始时间</UiLabel><Input type="datetime-local" value={start} onChange={e=>setStart(e.target.value)}/></label>
          <label className="grid gap-1"><UiLabel>截止时间</UiLabel><Input type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)}/></label>
          {start && end && end<=start && <p role="alert"><UiLabel>截止时间须晚于开始时间</UiLabel></p>}
          <p className="text-muted-foreground"><UiLabel>确认后将通知本课程在读学生。</UiLabel></p>
        </>}
      </div>
      {error && <div role="alert" className="text-sm text-destructive"><UiLabel>{error}</UiLabel>
        {!preview && mode!=='publish' && <Button variant="link" onClick={()=>setRetry(n=>n+1)}><UiLabel>重试</UiLabel></Button>}
      </div>}
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={close}><UiLabel>取消</UiLabel></Button>
        <Button disabled={busy || !ready} onClick={submit}><UiLabel>{busy?'处理中…':confirm[mode]}</UiLabel></Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
