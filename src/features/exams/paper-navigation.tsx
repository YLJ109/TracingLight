import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useEffect,useState } from 'react';
import { Flag,LayoutGrid,Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Dialog,DialogContent,DialogTitle,DialogTrigger } from '@/components/ui/dialog';
import { hasAnswer } from './take-types';
import type { ExamSession } from './use-exam-session';

export function PaperNavigation({session}:{session:ExamSession}){
  const uiText=useUiText();
  const {data,sections,answers,marked,answeredCount,markedCount,displayNum,activeQId,goToQuestion,
    setShowSubmit,remaining,submitting,autoSubmitted,fsCover}=session;
  const [open,setOpen]=useState(false);
  const [filter,setFilter]=useState<'all'|'blank'|'marked'>('all');
  const disabled=remaining===0||submitting||autoSubmitted||!!fsCover;
  useEffect(()=>{if(disabled)setOpen(false);},[disabled]);
  if(!data)return null;
  const total=data.paper.length;
  const visible=sections.map(section=>({...section,items:section.items.filter(p=>
    filter==='all'||(filter==='blank'?!hasAnswer(p.question_type,answers[p.id]):marked[p.id]))})).filter(s=>s.items.length);
  const jump=(id:number)=>{
    setOpen(false);
    goToQuestion(id);
  };
  const sheet=<>
    <div className="space-y-3">
      <div className="flex items-center justify-between text-sm">
        <span><UiLabel>已作答</UiLabel> {answeredCount} / {total}</span><span className="text-muted-foreground"><UiLabel>标记</UiLabel> {markedCount}</span>
      </div>
      <Progress value={total?answeredCount/total*100:0} className="h-1.5"/>
      <div className="flex rounded-lg bg-muted p-1">
        {([['all','全部'],['blank','未答 '+(total-answeredCount)],['marked','已标记']] as const).map(([key,title])=>
          <button key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}
            className="min-h-9 flex-1 rounded-md text-sm text-muted-foreground aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-xs"><UiLabel>{title}</UiLabel></button>)}
      </div>
    </div>
    <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-1">
      {visible.map(sec=><section key={sec.key}>
        <h3 className="mb-2 text-sm font-medium"><UiLabel>{sec.title}</UiLabel></h3>
        <div className="grid grid-cols-5 gap-2">
          {sec.items.map(p=>{
            const filled=hasAnswer(p.question_type,answers[p.id]);
            return <button key={p.id} type="button" onClick={()=>jump(p.id)}
              aria-label={uiText('第 '+displayNum[p.id]+' 题，'+(filled?'已答':'未答')+(marked[p.id]?'，已标记':''))}
              aria-current={p.id===activeQId?'step':undefined}
              className={'relative h-11 rounded-lg border text-sm font-semibold aria-current:ring-2 aria-current:ring-primary aria-current:ring-offset-1 '+(filled?'border-primary/20 bg-primary/10 text-primary':'text-muted-foreground')}>
              {displayNum[p.id]}{marked[p.id]&&<Flag className="absolute top-1 right-1 size-3 fill-amber-500 text-amber-600"/>}
            </button>;
          })}
        </div>
      </section>)}
      {!visible.length&&<p className="py-4 text-center text-sm text-muted-foreground"><UiLabel>{filter==='blank'?'已全部作答':'暂无标记题目'}</UiLabel></p>}
    </div>
  </>;
  const submit=<Button disabled={disabled} onClick={()=>setShowSubmit(true)}><Send/><UiLabel>交卷</UiLabel></Button>;
  return <>
    <aside inert={disabled} className="sticky top-28 hidden max-h-[calc(100dvh-8rem)] w-72 shrink-0 flex-col gap-4 self-start rounded-xl border bg-card p-4 shadow-xs lg:flex">
      <h2 className="flex items-center gap-2 font-semibold"><LayoutGrid className="size-4 text-primary"/><UiLabel>答题卡</UiLabel></h2>
      {sheet}{submit}
    </aside>
    <div className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-2 border-t bg-card px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
      <Dialog open={open&&!disabled} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button disabled={disabled} variant="outline"><LayoutGrid/><UiLabel>答题卡</UiLabel></Button></DialogTrigger>
        <DialogContent aria-describedby={undefined} onCloseAutoFocus={e=>e.preventDefault()} className="flex max-h-[80dvh] flex-col bg-card">
          <DialogTitle><UiLabel>答题卡</UiLabel></DialogTitle>{sheet}
        </DialogContent>
      </Dialog>
      <span className="text-sm text-muted-foreground tabular-nums"><UiLabel>{total===answeredCount?'全部已答':'剩余 '+(total-answeredCount)+' 题'}</UiLabel></span>
      {submit}
    </div>
  </>;
}
