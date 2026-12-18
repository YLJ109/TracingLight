'use client';
import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { SearchField } from '@/components/ui/workspace';

export type QueueEntry = {
  studentId:number; studentName:string; status:string; gradedCount:number; totalQuestions:number; index:number;
};

export function StudentQueue({rows,current,select,disabled}:{
  rows:QueueEntry[]; current:number; select:(id:number)=>void; disabled:boolean;
}) {
  const uiText=useUiText();
  const [query,setQuery]=useState('');
  const visible=rows.filter(row=>row.studentName.includes(query.trim()));
  return <aside className="hidden overflow-hidden rounded-xl border bg-card min-[83.125rem]:block">
    <div className="space-y-3 border-b p-3">
      <h2 className="text-sm font-semibold"><UiLabel>学生名单</UiLabel> <span className="text-muted-foreground">{rows.length}</span></h2>
      <SearchField className="w-full" placeholder={uiText("搜索姓名")} value={query} onChange={e=>setQuery(e.target.value)}/>
    </div>
    <div className="max-h-[calc(100dvh-20rem)] min-h-40 space-y-1 overflow-auto p-2">
      {visible.map(row=><button key={row.studentId} disabled={disabled} aria-current={current===row.studentId}
        onClick={()=>select(row.studentId)}
        className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-muted aria-current:bg-accent aria-current:font-semibold aria-current:text-primary">
        <span className="min-w-0 flex-1 break-all">{row.studentName}</span>
        <span className="text-xs tabular-nums text-muted-foreground"><UiLabel>{row.status==='completed'?'已批完':
          row.status==='pending'?'未交':row.gradedCount+' / '+row.totalQuestions}</UiLabel></span>
      </button>)}
      {!visible.length&&<p className="py-3 text-center text-sm text-muted-foreground"><UiLabel>未找到学生</UiLabel></p>}
    </div>
  </aside>;
}
