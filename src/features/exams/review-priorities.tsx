'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Loader2, Sparkles } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import type { ReviewTopic } from '@/lib/exam-review';
import { Button } from '@/components/ui/button';

export function ReviewPriorities({examId, courseId, topics, onReview}:{
  examId:number; courseId:number; topics:ReviewTopic[]; onReview:(position:number)=>void;
}) {
  const uiText=useUiText();
  const [expanded,setExpanded] = useState(false);
  const [busy,setBusy] = useState(false);
  const [text,setText] = useState('');
  const [error,setError] = useState('');
  const pending = useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);

  async function generate() {
    if (pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch('/api/student/exams/'+examId+'/result',{
        method:'POST',signal:AbortSignal.any([request.signal,AbortSignal.timeout(65000)]),
      });
      const result = await response.json();
      if (!request.signal.aborted) {
        if (response.ok && result.advice) setText(result.advice);
        else setError(result.error || '建议生成失败，请重试');
      }
    } catch {
      if (!request.signal.aborted) setError('连接中断，请检查网络后重试');
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return <section aria-label={uiText("本次复习重点")} className="divide-y overflow-hidden rounded-xl border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
      <h2 className="text-sm font-semibold"><UiLabel>复习重点</UiLabel> <span className="ml-1 font-normal text-muted-foreground">{topics.length} <UiLabel>个知识点</UiLabel></span></h2>
      {!text && <Button disabled={busy} variant="outline" className="max-sm:h-11" onClick={generate}>
        {busy ? <Loader2 className="animate-spin"/> : <Sparkles/>}<UiLabel>{busy?'生成中':error?'重试生成':'AI 复习建议'}</UiLabel>
      </Button>}
    </div>
    {error && <p role="alert" className="px-4 py-3 text-sm text-destructive"><UiLabel>{error}</UiLabel></p>}
    {text && <div role="status" className="bg-accent/40 px-4 py-3 text-sm">
      <p className="mb-1 font-medium text-primary"><UiLabel>AI 复习建议</UiLabel></p>
      <p className="whitespace-pre-wrap break-words leading-relaxed"><UiLabel>{text}</UiLabel></p>
    </div>}
    {(expanded?topics:topics.slice(0,3)).map(topic=>
      <div key={topic.id} className="grid grid-cols-2 items-center gap-x-3 px-4 py-2 text-sm sm:grid-cols-[1fr_auto_auto_auto]">
        <span className="break-words font-medium">{topic.name}</span>
        <span className="text-right tabular-nums text-muted-foreground">{topic.earned} / {topic.full} <UiLabel>分</UiLabel></span>
        <Button className="max-sm:h-11 max-sm:justify-start max-sm:px-0" variant="ghost" onClick={()=>onReview(topic.missed[0])}>
          <UiLabel>复盘第</UiLabel> {topic.missed[0]} <UiLabel>题</UiLabel>
        </Button>
        <Button asChild variant="link" className="justify-end px-0 max-sm:h-11">
          <Link href={'/student/knowledge-graph?view=path&course_id='+courseId+'&focus_kp='+topic.id}><UiLabel>学习路径</UiLabel><ArrowUpRight/></Link>
        </Button>
      </div>)}
    {topics.length>3 && <Button className="w-full rounded-none max-sm:h-11" variant="ghost"
      aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><UiLabel>{expanded?'收起':'查看全部复习重点'}</UiLabel></Button>}
  </section>;
}
