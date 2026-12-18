import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { ArrowDown, ArrowUp, X, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { Card } from '@/components/ui/card';

interface SelectionProps<T> {
  questions: T[];
  scores: Record<number,number>;
  total: number;
  onChange: (items:T[])=>void;
  onContinue: ()=>void;
}

export function QuestionSelection<T extends {id:number;content:string}>({
  questions,scores,total,onChange,onContinue
}:SelectionProps<T>) {
  const uiText=useUiText();
  function move(index:number,offset:number) {
    const next = [...questions];
    const [item] = next.splice(index,1);
    next.splice(index+offset,0,item);
    onChange(next);
  }

  return <aside className="min-w-0 lg:sticky lg:top-4">
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b bg-primary/[0.035] p-4">
        <h2 className="flex items-center gap-2 font-semibold"><FeatureIcon name="check" className="size-6"/><UiLabel>已选题目 ·</UiLabel> {questions.length}</h2>
        <span className="text-sm font-medium text-primary">{total} <UiLabel>分</UiLabel></span>
      </div>
      <ol className="max-h-[max(12rem,calc(100dvh-22rem))] divide-y overflow-auto">
        {questions.map((q,i)=><li key={q.id} className="space-y-1 px-4 py-3">
          <p className="line-clamp-2 break-all text-sm" title={q.content}>{i+1}. {q.content}</p>
          <div className="flex items-center gap-1">
            <span className="mr-auto text-xs tabular-nums text-muted-foreground">{scores[q.id]} <UiLabel>分</UiLabel></span>
            <Button variant="ghost" size="icon" className="size-7" aria-label={uiText(`上移第${i+1}题`)} disabled={!i} onClick={()=>move(i,-1)}><ArrowUp/></Button>
            <Button variant="ghost" size="icon" className="size-7" aria-label={uiText(`下移第${i+1}题`)} disabled={i===questions.length-1} onClick={()=>move(i,1)}><ArrowDown/></Button>
            <Button variant="ghost" size="icon" className="size-7" aria-label={uiText(`移除第${i+1}题`)} onClick={()=>onChange(questions.filter(item=>item.id!==q.id))}><X/></Button>
          </div>
        </li>)}
      </ol>
      {!questions.length && <p className="px-4 py-8 text-center text-sm text-muted-foreground"><UiLabel>勾选题目后，可在这里调整题序</UiLabel></p>}
      <div className="space-y-3 border-t p-4">
        <p className="text-xs leading-5 text-muted-foreground"><UiLabel>{questions.length>100?'每题至少 1 分，请将题量减至 100 题以内。':'按题型和难度自动分配 100 分。'}</UiLabel></p>
        <Button className="w-full" onClick={onContinue} disabled={!questions.length || total!==100}><UiLabel>下一步，设置作业</UiLabel><ArrowRight/></Button>
      </div>
    </Card>
  </aside>;
}
