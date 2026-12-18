'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-fetch';

export function CaptureHistory({examId,attemptId,name}:{examId:number;attemptId:number;name:string}) {
  const uiText=useUiText();
  const endpoint='/api/teacher/exams/'+examId+'/captures?attempt_id='+attemptId;
  const [open,setOpen]=useState(false);
  const [times,setTimes]=useState<number[]>([]);
  const [current,setCurrent]=useState(0);
  const [status,setStatus]=useState<'loading'|'failed'|'ready'>('loading');
  const [broken,setBroken]=useState(0);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    if (!open) return;
    const controller=new AbortController();
    const load=async()=>{
      try {
        const response=await apiFetch(endpoint,{signal:controller.signal});
        if (!response.ok) throw Error();
        const {captures}:{captures:number[]}=await response.json();
        if (controller.signal.aborted) return;
        setTimes(captures);
        setCurrent(previous=>captures.includes(previous)?previous:captures[0]??0);
        setStatus('ready');
      } catch {
        if(!controller.signal.aborted)setStatus('failed');
      }
    };
    void load();
    const timer=setInterval(()=>void load(),15000);
    return ()=>{controller.abort();clearInterval(timer);};
  },[endpoint,open,retry]);
  return <Dialog open={open} onOpenChange={value=>{
    setOpen(value); setStatus('loading'); setCurrent(0); setBroken(0);
  }}>
    <DialogTrigger asChild>
      <Button size="sm" variant="outline" aria-label={uiText('查看'+name+'的考试截图')}><Camera/><UiLabel>考试截图</UiLabel></Button>
    </DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
      <DialogTitle>{name}<UiLabel>的考试截图</UiLabel></DialogTitle>
      <DialogDescription><UiLabel>仅显示已授权的考试标签页截图，保留 24 小时。</UiLabel></DialogDescription>
      {status==='loading'?<p role="status"><UiLabel>正在读取截图…</UiLabel></p>:status==='failed'||(current && current===broken)?
        <div role="alert"><UiLabel>读取截图失败</UiLabel> <Button variant="outline" onClick={()=>{setBroken(0);setStatus('loading');setRetry(n=>n+1);}}><UiLabel>重试</UiLabel></Button></div>
        :!current?<p><UiLabel>暂未收到截图</UiLabel></p>:<>
          <label className="flex flex-wrap items-center gap-2 text-sm"><UiLabel>采集时间</UiLabel>
            <select className="rounded-lg border bg-card p-2" value={current} onChange={e=>setCurrent(Number(e.target.value))}>
              {times.map(at=><option key={at} value={at}>{new Date(at).toLocaleString('zh-CN',{hour12:false})}</option>)}
            </select>
            <span className="text-muted-foreground"><UiLabel>共</UiLabel> {times.length} <UiLabel>张</UiLabel></span>
          </label>
          {/* 使用已认证的同源请求，避免图片优化服务缓存试卷。 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={current} className="max-h-[63dvh] w-full rounded-lg border object-contain" alt={uiText("考试标签页截图")}
            src={endpoint+'&at='+current} onError={()=>setBroken(current)}/>
        </>}
    </DialogContent>
  </Dialog>;
}
