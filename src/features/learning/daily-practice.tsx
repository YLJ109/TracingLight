import { Label as UiLabel } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { usePractice } from './use-practice';
import { PracticeDialog } from './practice-dialog';

export interface WeakPoint {knowledgePointId:number;knowledgePointName:string;masteryRate:number}
export function DailyPractice({topics,completed,onDone}:{
  topics:WeakPoint[];completed:Set<number>;onDone:(id:number)=>void;
}){
  const [expanded,setExpanded]=useState(false);
  const actions=usePractice(onDone);
  return <section id="daily-practice" tabIndex={-1} className="scroll-mt-24 overflow-hidden rounded-xl border bg-card shadow-xs">
    <header className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-3">
      <FeatureIcon name="target" className="size-6"/><h2 className="font-semibold"><UiLabel>薄弱知识点专项</UiLabel></h2>
      <span className="text-sm text-muted-foreground">{topics.length}</span>
      <Link href="/student/recommend" className="ml-auto flex items-center gap-1 text-sm text-primary"><UiLabel>学习建议</UiLabel><ChevronRight className="size-4"/></Link>
    </header>
    {!topics.length&&<p className="p-4 text-sm text-muted-foreground"><UiLabel>暂无薄弱知识点</UiLabel></p>}
    <ul className="grid sm:grid-cols-2 xl:grid-cols-3">
      {topics.slice(0,expanded?topics.length:6).map(k=>{
        const id=k.knowledgePointId;
        const resume=actions.cache.has(id);
        return <li key={id} className="flex min-w-0 items-center gap-4 border-b px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="mb-2 flex items-center gap-2 text-sm">
              <span className="truncate" title={k.knowledgePointName}>{k.knowledgePointName}</span>
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">{k.masteryRate}%</span>
            </p>
            <Progress value={k.masteryRate} className="h-1.5"/>
          </div>
          <Button size="sm" className="max-md:min-h-11" variant="outline" disabled={!!actions.practice}
            onClick={()=>actions.startPractice({id,knowledge_point_id:id,knowledge_point_name:k.knowledgePointName})}>
            <UiLabel>{resume?'继续练习':completed.has(id)?'再来一组':'开始练习'}</UiLabel>
          </Button>
        </li>;
      })}
    </ul>
    {topics.length>6&&<button className="w-full py-3 text-sm text-primary hover:bg-muted/40"
      aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><UiLabel>{expanded?'收起':'查看全部 '+topics.length+' 个知识点'}</UiLabel></button>}
    <PracticeDialog {...actions}/>
  </section>;
}
