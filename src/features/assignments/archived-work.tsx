'use client';

import { useEffect, useRef, useState } from 'react';
import { Grid2X2 } from 'lucide-react';
import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { AttachmentReadView } from '@/features/assignments/attachment-answer';
import { QuestionReview } from '@/features/grading/question-review';
import { QUESTION_TYPE_LABELS } from '@/lib/labels';
import type { ArchivedQuestion } from '@/lib/archived-question-parser';

export type ArchivedWork = { questions: ArchivedQuestion[]; original: string | null };

export function ArchivedWorkView({archive}:{archive:ArchivedWork}) {
  const uiText=useUiText();
  const [active,setActive]=useState(0);
  const [open,setOpen]=useState(false);
  const list=useRef<HTMLDivElement>(null);
  const grid=useRef<HTMLElement>(null);
  const {questions}=archive;

  useEffect(()=>{
    const container=list.current;
    const surface=container?.closest('.page-surface');
    if (!container || !surface || !questions.length) return;
    const cards=Array.from(container.querySelectorAll<HTMLElement>('[data-archive-number]'));
    let frame=0;
    function update() {
      frame=0;
      if (!surface) return;
      const bounds=surface.getBoundingClientRect();
      const line=bounds.top+Math.min(160,bounds.height*.3);
      const atEnd=surface.scrollTop+surface.clientHeight>=surface.scrollHeight-2;
      let index=cards.length-1;
      if (!atEnd) {
        let low=0,high=cards.length;
        while(low<high) {
          const mid=(low+high)>>1;
          if (cards[mid].getBoundingClientRect().top<=line) low=mid+1;
          else high=mid;
        }
        index=Math.max(0,low-1);
      }
      setActive(index);
    }
    function schedule() { if (!frame) frame=requestAnimationFrame(update); }
    const observer=new ResizeObserver(schedule);
    observer.observe(container);
    observer.observe(surface);
    surface.addEventListener('scroll',schedule,{passive:true});
    schedule();
    return ()=>{
      observer.disconnect();
      surface.removeEventListener('scroll',schedule);
      cancelAnimationFrame(frame);
    };
  },[questions]);

  useEffect(()=>{
    const nav=grid.current;
    const button=nav?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!nav || !button) return;
    const box=nav.getBoundingClientRect(),tile=button.getBoundingClientRect();
    if (tile.top<box.top) nav.scrollTop+=tile.top-box.top-4;
    else if (tile.bottom>box.bottom) nav.scrollTop+=tile.bottom-box.bottom+4;
  },[active]);

  function jump(index:number) {
    setOpen(false);
    const target=list.current?.querySelector<HTMLElement>('[data-archive-number="'+questions[index].number+'"]');
    if (!target) return;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({block:'start',behavior:reduced?'instant':'smooth'});
  }

  const groups=new Map<string,number[]>();
  questions.forEach(({type},index)=>{
    if (!groups.has(type)) groups.set(type,[]);
    groups.get(type)!.push(index);
  });
  const tiles=Array.from(groups,([type,indices])=><section key={type}>
    <h3 className="mb-2 flex justify-between text-xs text-muted-foreground">
      <UiLabel>{QUESTION_TYPE_LABELS[type] ?? type}</UiLabel><span>{indices.length} <UiLabel>题</UiLabel></span>
    </h3>
    <div className="grid grid-cols-5 gap-2">
      {indices.map(index=>{
        const row=questions[index];
        return <button key={row.number} type="button" aria-current={active===index}
          aria-label={uiText('第 '+row.number+' 题')} onClick={()=>jump(index)}
          className="h-11 rounded-lg bg-muted text-sm font-medium tabular-nums hover:ring-1 hover:ring-primary focus-visible:ring-2 aria-current:bg-primary aria-current:text-primary-foreground lg:h-9">
          {row.number}
        </button>;
      })}
    </div>
  </section>);
  const progress=<span className="text-sm tabular-nums text-primary">{questions[active]?.number} / {questions.length}</span>;
  return <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
    <div ref={list} className="min-w-0 space-y-4">
      {questions.map(item=><article key={item.number} data-archive-number={item.number} className="scroll-mt-16 lg:scroll-mt-1">
        <QuestionReview idx={item.number-1} archive={item} detail={{
          question:{id:item.number,content:item.prompt,question_type:item.type,options:item.options,
            answer:item.reference,default_score:0,knowledge_point:null},
          answer:{id:item.number,student_answer:item.response,is_submitted:true},
          grading:null,
        }}/>
      </article>)}
      {!questions.length&&<p className="text-sm text-muted-foreground"><UiLabel>这份历史作业暂无可核实的逐题数据。</UiLabel></p>}
      {archive.original&&<details className="rounded-xl border bg-card p-4">
        <summary className="cursor-pointer text-sm font-medium"><UiLabel>作业原件</UiLabel></summary>
        <div className="pt-3"><AttachmentReadView value={archive.original} heading="原始文件"/></div>
      </details>}
    </div>
    {questions.length>0&&<aside className="sticky top-0 z-10 order-first min-w-0 self-start rounded-xl border bg-card shadow-xs lg:order-last lg:top-4">
      <div className="hidden items-center justify-between border-b px-4 py-3 lg:flex"><h2 className="font-semibold"><UiLabel>答题卡</UiLabel></h2>{progress}</div>
      <nav ref={grid} aria-label={uiText('答题卡')} className="hidden max-h-[calc(100dvh-13rem)] space-y-4 overflow-auto p-4 lg:block">{tiles}</nav>
      <button type="button" className="flex min-h-12 w-full items-center gap-2 px-4 text-sm lg:hidden" aria-expanded={open} onClick={()=>setOpen(true)}>
        <Grid2X2 className="size-4 text-primary"/><UiLabel>答题卡</UiLabel>{progress}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="max-h-[80dvh] overflow-auto rounded-t-xl p-5">
          <SheetTitle><UiLabel>答题卡</UiLabel></SheetTitle>
          <SheetDescription>{questions.length} <UiLabel>题，选择题号跳转</UiLabel></SheetDescription>
          <nav aria-label={uiText('答题卡')} className="space-y-4">{tiles}</nav>
        </SheetContent>
      </Sheet>
    </aside>}
  </div>;
}
