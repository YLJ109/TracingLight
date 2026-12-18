import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { ChevronDown, Lock, LockOpen, PencilLine, Trash2 } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { DIFFICULTY_LABELS, QUESTION_TYPE_LABELS } from '@/lib/labels';
import { Solution } from './solution';
import type { Question } from './questions';

interface Props {
  questions:Question[];
  selected:Set<number>;
  busy:boolean;
  toggle:(id:number)=>void;
  edit:(q:Question)=>void;
  lock:(q:Question)=>void;
  remove:(id:number)=>void;
}

const row='grid grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 lg:grid-cols-[1.25rem_minmax(0,1fr)_7rem_6rem_6rem_7rem]';
const difficultyTone:Record<string,string>={easy:'bg-primary',medium:'bg-amber-500',hard:'bg-rose-500'};

export function QuestionRows({questions,selected,busy,toggle,edit,lock,remove}:Props) {
  const uiText=useUiText();
  const [expanded,setExpanded]=useState<number|null>(null);
  return <>
    <div className={row+' hidden border-b bg-muted/60 py-2 text-xs font-medium text-muted-foreground lg:grid'}>
      <span/><span><UiLabel>题目与知识点</UiLabel></span><span><UiLabel>难度 / 分值</UiLabel></span><span><UiLabel>正确率</UiLabel></span><span><UiLabel>布置次数</UiLabel></span><span className="text-center"><UiLabel>操作</UiLabel></span>
    </div>
    <ul className="divide-y">
      {questions.map(q=>{
        const open=expanded===q.id;
        const topic=[q.course?.short_name||q.course?.name,q.knowledge_point?.name].filter(Boolean).join(' · ');
        return <li key={q.id} data-selected={selected.has(q.id)}
          className={row+' py-3 transition-colors hover:bg-muted/30 data-[selected=true]:bg-primary/5'}>
          <Checkbox aria-label={uiText('选择题目 '+q.id)} checked={selected.has(q.id)} disabled={busy} onCheckedChange={()=>toggle(q.id)}/>
          <button className="group min-w-0 space-y-1 text-left" aria-expanded={open} onClick={()=>setExpanded(open?null:q.id)}>
            <span className="flex items-center gap-2 text-sm font-medium leading-5 group-hover:text-primary">
              <span className={open?'whitespace-pre-wrap [overflow-wrap:anywhere]':'line-clamp-2 [overflow-wrap:anywhere]'}>{q.content}</span>
              <ChevronDown className={'size-3.5 shrink-0 text-muted-foreground '+(open?'rotate-180':'')}/>
            </span>
            <span className="flex items-center gap-2 text-xs leading-5 text-muted-foreground">
              <span className="shrink-0 text-primary"><UiLabel>{QUESTION_TYPE_LABELS[q.question_type]??'其他'}</UiLabel></span>
              <span className="truncate" title={topic}>{topic}</span>
              {q.locked&&<span className="inline-flex shrink-0 items-center gap-1"><Lock className="size-3"/><UiLabel>已锁定</UiLabel></span>}
            </span>
          </button>
          <span className="col-start-2 flex flex-wrap items-center gap-2 text-xs tabular-nums lg:col-auto lg:text-sm">
            <i className={'size-1.5 rounded-full '+difficultyTone[q.difficulty]}/>
            <UiLabel>{DIFFICULTY_LABELS[q.difficulty]}</UiLabel><span className="text-muted-foreground">{q.default_score} <UiLabel>分</UiLabel></span>
            <span className="text-muted-foreground lg:hidden"><UiLabel>正确率</UiLabel> {q.accuracy==null?'—':q.accuracy+'%'} · <UiLabel>{q.used_count?'已布置 '+q.used_count+' 次':'未布置'}</UiLabel></span>
          </span>
          <span className="hidden text-sm tabular-nums lg:block" title={uiText('已批改 '+(q.accuracy_attempts??0)+' 次')}>
            {q.accuracy==null?<span className="text-muted-foreground">—</span>:q.accuracy+'%'}
          </span>
          <span className="hidden text-sm tabular-nums lg:block">{q.used_count?q.used_count+' 次':<span className="text-muted-foreground"><UiLabel>未布置</UiLabel></span>}</span>
          <div className="col-start-2 flex items-center gap-1 text-muted-foreground lg:col-auto lg:justify-center [&_button]:size-11 lg:[&_button]:size-8">
            <Button variant="ghost" size="icon" aria-label={uiText(q.locked?'解锁题目':'锁定题目')} title={uiText(q.locked?'解锁题目':'锁定后组卷时不能选用')}
              disabled={busy} onClick={()=>lock(q)}>{q.locked?<Lock className="text-primary"/>:<LockOpen/>}</Button>
            <Button variant="ghost" size="icon" aria-label={uiText("编辑题目")} title={uiText("编辑题目")} onClick={()=>edit(q)} disabled={busy}><PencilLine/></Button>
            <Button variant="ghost" size="icon" aria-label={uiText("删除题目")} title={uiText("删除题目")} className="hover:bg-destructive/10 hover:text-destructive"
              onClick={()=>remove(q.id)} disabled={busy}><Trash2/></Button>
          </div>
          {open&&<div className="col-span-full pt-2 lg:col-start-2"><Solution question={q}/></div>}
        </li>;
      })}
    </ul>
  </>;
}
