'use client';

import { Label as UiLabel } from '@/i18n/locale';
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api-fetch';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';

export function ClassReport({classId}:{classId:string}) {
  const [open,setOpen]=useState(false);
  const [text,setText]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function generate() {
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;
    setBusy(true);
    setOpen(true);
    setError('');
    try {
      const response=await apiFetch('/api/ai/report',{method:'POST',body:JSON.stringify({class_id:Number(classId)}),signal:controller.signal});
      const value=await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {setError(value.error||'报告生成失败');return;}
      const metrics=value.summary.map((m:{type:string;participants:number;count:number;score:number;possible:number})=>
        m.type+' · '+m.participants+' 人 · '+m.count+' 条评分 · '+m.score+' / '+m.possible).join('\n');
      setText('班级 '+classId+' · 已公布作业\n'+metrics+'\n\n'+value.report);
    } catch { if(!controller.signal.aborted)setError('网络异常，请稍后重试'); }
    finally {if(pending.current===controller)setBusy(false);}
  }
  function download() {
    const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='班级学情-'+classId+'.md';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <>
    <Button variant="outline" onClick={()=>text?setOpen(true):void generate()}><UiLabel>班级 AI 报告</UiLabel></Button>
    <Dialog open={open} onOpenChange={value=>{if(!value)pending.current?.abort();setOpen(value);}}>
      <DialogContent>
        <DialogTitle><UiLabel>班级学情报告</UiLabel></DialogTitle>
        {busy?<p role="status"><UiLabel>正在汇总已公布成绩并生成报告…</UiLabel></p>:error?<p role="alert"><UiLabel>{error}</UiLabel></p>:
          <div className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words text-sm leading-6"><UiLabel>{text}</UiLabel></div>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={generate}><UiLabel>重新生成</UiLabel></Button>
          <Button disabled={busy||!!error||!text} onClick={download}><UiLabel>导出 Markdown</UiLabel></Button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
