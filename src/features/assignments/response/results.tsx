import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { formatScore, scoreStatus } from '@/features/grading/score-display';
import RichContentView from '@/components/rich-content-view';
import { AttachmentReadView } from '../attachment-answer';
import type { AssignmentDetail, Grading } from './types';

export function Results({detail,grades,jump}:{detail:AssignmentDetail;grades:Map<number,Grading>;jump:(id:number)=>void}) {
  const uiText=useUiText();
  const [lostOnly,setLostOnly]=useState(false);
  const items=detail.questions.map((q,i)=>({q,n:i+1,g:grades.get(q.id)}));
  const missed=items.filter(({g})=>g && g.total_score<g.full_score);
  const answers=new Map(detail.answers.map(a=>[a.question_id,a.student_answer]));
  const visible=lostOnly?missed:items;
  const filter=<div className="flex flex-wrap items-center justify-between gap-2">
    <h2 className="font-semibold">{items.length} <UiLabel>道题 ·</UiLabel> {missed.length} <UiLabel>道失分</UiLabel></h2>
    {!!missed.length && <Button size="sm" variant={lostOnly?'secondary':'outline'} aria-pressed={lostOnly}
      onClick={()=>setLostOnly(!lostOnly)}><UiLabel>只看失分题</UiLabel></Button>}
  </div>;
  return <>
    <TabsContent value="result">
      <Card className="gap-0 overflow-hidden py-0">
        <div className="p-4">{filter}</div>
        {visible.map(({q,n,g})=><button key={q.id} onClick={()=>jump(q.id)} aria-label={uiText('查看第 '+n+' 题')}
          className="flex w-full items-center gap-3 border-t px-4 py-3 text-left text-sm hover:bg-muted">
          <span className="tabular-nums text-muted-foreground">{n}</span>
          <span className="min-w-0 flex-1 truncate">{q.content}</span>
          {g && <strong className={'whitespace-nowrap tabular-nums '+scoreStatus(g.total_score,g.full_score).text}>
            {formatScore(g.total_score)} / {formatScore(g.full_score)}
          </strong>}
          <ChevronRight className="size-4 text-muted-foreground"/>
        </button>)}
      </Card>
    </TabsContent>
    <TabsContent value="analysis" className="space-y-3">
      {filter}
      {visible.map(({q,n})=><Card key={q.id}>
        <CardContent className="space-y-3 break-words text-sm">
          <h3 className="whitespace-pre-wrap font-semibold leading-6">{n}. {q.content}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded-lg bg-muted p-3">
              <p className="mb-1 text-xs text-muted-foreground"><UiLabel>你的作答</UiLabel></p>
              {q.question_type==='attachment'?<AttachmentReadView value={answers.get(q.id)??''}/>:
                <RichContentView content={answers.get(q.id)||'未作答'}/>}
            </div>
            <div className="min-w-0 rounded-lg bg-accent p-3">
              <p className="mb-1 text-xs text-primary"><UiLabel>参考答案</UiLabel></p>
              <p className="whitespace-pre-wrap">{q.answer||'—'}</p>
            </div>
          </div>
          <p className="whitespace-pre-wrap leading-6"><UiLabel>{q.analysis||'本题暂无解析'}</UiLabel></p>
        </CardContent>
      </Card>)}
    </TabsContent>
  </>;
}
