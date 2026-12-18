'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import {useMemo,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle,DialogTrigger} from '@/components/ui/dialog';
import {questionTypeLabel} from '@/lib/labels';
import {Shuffle} from 'lucide-react';
import {assemblePaper,quantities,type PaperTemplate} from './assemble-paper';

export function PaperBuilder<T extends {id:number;question_type:string}>({
  bank,templates,selected,onApply,
}:{bank:T[];templates:PaperTemplate[];selected:T[];onApply:(questions:T[])=>void}){
  const uiText=useUiText();
  const [open,setOpen]=useState(false);
  const [source,setSource]=useState('');
  const [plan,setPlan]=useState(new Map<string,number>());
  const [error,setError]=useState('');
  const available=useMemo(()=>quantities(bank),[bank]);
  const byId=useMemo(()=>new Map(bank.map(q=>[q.id,q])),[bank]);
  const template=templates.find(t=>String(t.id)===source);
  const resolve=(t:PaperTemplate)=>t.question_ids.flatMap(id=>byId.get(id)??[]);
  const original=template?resolve(template):[];
  const missing=(template?.question_ids.length??0)-original.length;
  const total=[...plan.values()].reduce((sum,n)=>sum+n,0);

  function choose(next:string) {
    const row=templates.find(t=>String(t.id)===next);
    setSource(next);
    setError('');
    setPlan(quantities(row?resolve(row):selected));
  }
  function apply(originalQuestions?:T[]) {
    try {
      const questions=originalQuestions??assemblePaper(bank,plan);
      if(!questions.length||questions.length>100||new Set(questions.map(q=>q.id)).size!==questions.length)
        throw new Error('模板题目无效，请调整题数后重新抽题');
      onApply(questions);
      setOpen(false);
    } catch(e){setError(e instanceof Error?e.message:'组卷失败，请刷新题库');}
  }

  return <Dialog open={open} onOpenChange={next=>{if(next)choose('');setOpen(next);}}>
    <DialogTrigger asChild><Button variant="outline" disabled={!bank.length}><Shuffle/><UiLabel>随机组卷</UiLabel></Button></DialogTrigger>
    <DialogContent className="max-h-[88dvh] flex flex-col overflow-hidden">
      <DialogHeader>
        <DialogTitle><UiLabel>随机组卷与模板</UiLabel></DialogTitle>
        <DialogDescription><UiLabel>从本课程可用题库抽取。保存的考试草稿和已发布试卷均可作为模板。</UiLabel></DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-3 overflow-y-auto px-1 py-1">
        <label className="block text-sm"><UiLabel>试卷模板</UiLabel>
          <select className="mt-1.5 block h-11 w-full min-w-0 rounded-lg border bg-card px-2 sm:h-9"
            aria-label={uiText("试卷模板")} value={source} onChange={e=>choose(e.target.value)}>
            <option value=""><UiLabel>按当前选题调整</UiLabel></option>
            {templates.map(t=><option key={t.id} value={t.id}>{t.title} · {t.question_ids.length} <UiLabel>题 · #</UiLabel>{t.id}</option>)}
          </select>
        </label>
        {!!missing&&<p role="alert" className="text-sm text-destructive"><UiLabel>有</UiLabel> {missing} <UiLabel>道题已停用或锁定，仅填入可用题数量，请核对后重新抽题。</UiLabel></p>}
        <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {[...available].map(([type,count])=><label key={type} className="flex items-center justify-between gap-2 text-sm">
            <span><UiLabel>{questionTypeLabel(type)}</UiLabel><span className="ml-1 text-xs text-muted-foreground"><UiLabel>共</UiLabel> {count}</span></span>
            <Input type="number" min={0} max={Math.min(count,100)} aria-label={uiText(questionTypeLabel(type)+'数量')}
              value={plan.get(type)||''} placeholder="0" className="h-11 w-20 sm:h-9"
              onChange={e=>{setPlan(new Map(plan).set(type,Number(e.target.value)));setError('');}}/>
          </label>)}
        </div>
        {error&&<p role="alert" className="text-sm text-destructive"><UiLabel>{error}</UiLabel></p>}
      </div>
      <div className="text-sm text-muted-foreground"><UiLabel>计划抽取</UiLabel> {total} <UiLabel>/ 100 题</UiLabel><UiLabel>{selected.length?'，应用后替换已选 '+selected.length+' 题':''}</UiLabel></div>
      <DialogFooter>
        {template&&<Button variant="outline" disabled={!!missing} onClick={()=>apply(original)}><UiLabel>复用原题</UiLabel></Button>}
        <Button onClick={()=>apply()}><UiLabel>按题型抽取</UiLabel></Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
