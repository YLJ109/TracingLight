'use client';

import { useState } from 'react';
import { Label as UiLabel } from '@/i18n/locale';
import { Card, CardContent } from '@/components/ui/card';
import { AttachmentReadView } from '@/features/assignments/attachment-answer';
import { QuestionReview } from '@/features/grading/question-review';
import type { ArchivedQuestion } from '@/lib/archived-question-parser';

export type ArchivedWork = { questions: ArchivedQuestion[]; original: string | null };

export function ArchivedWorkView({archive}:{archive:ArchivedWork}) {
  const [index,setIndex]=useState(0);
  const item=archive.questions[index];
  return <div className="min-w-0 space-y-4">
    {archive.questions.length>0&&<Card><CardContent className="space-y-2">
      <h2 className="font-semibold"><UiLabel>答题卡</UiLabel></h2>
      <nav aria-label="历史作业题号" className="flex max-h-36 flex-wrap gap-2 overflow-auto p-1">
        {archive.questions.map((row,i)=><button key={row.number} type="button" aria-current={index===i}
          className="size-11 rounded-lg border bg-card text-sm tabular-nums aria-current:border-primary aria-current:bg-accent"
          onClick={()=>setIndex(i)}>{row.number}</button>)}
      </nav>
    </CardContent></Card>}
    {item ? <QuestionReview idx={item.number-1} archive={{score:item.score}} detail={{
      question:{id:item.number,content:item.prompt,question_type:item.type,options:item.options,
        answer:item.reference,default_score:0,knowledge_point:null},
      answer:{id:item.number,student_answer:item.response,is_submitted:true},
      grading:null,
    }}/> : <p className="text-sm text-muted-foreground"><UiLabel>这份历史作业暂无可核实的逐题数据。</UiLabel></p>}
    {archive.original&&<details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer text-sm font-medium"><UiLabel>作业原件</UiLabel></summary>
      <div className="pt-3"><AttachmentReadView value={archive.original} heading="原始文件"/></div>
    </details>}
  </div>;
}
