'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useState } from 'react';
import { Card, CardHeader, CardContent, CardTitle } from '@/components/ui/card';

type Topic = {kpId:number;kpName:string;avgMastery:number};
type Cause = {type:string;count:number};
export function errorTypeLabel(t: string | null | undefined): string {
  const map: Record<string, string> = {
    concept_confusion: '概念混淆', calculation_error: '计算错误', calculation: '计算错误',
    logic_error: '逻辑错误', logic: '逻辑错误', knowledge_missing: '知识缺失', knowledge: '知识缺失',
    careless: '粗心大意', empty: '未作答', wrong: '答案错误', other: '其他',
  };
  return map[t || ''] || '其他';
}
const colors=['#087c72','#5274bb','#d49035','#9784c7','#65aaa8','#b36c78','#7992a5','#abbbc4'];

export function TeachingInsights({weak,strong,errors,resolved,course}:{
  weak:Topic[];strong:Topic[];errors:Cause[];resolved?:number;course:string;
}) {
  const uiText=useUiText();
  const [strengths,setStrengths]=useState(false);
  const topics=strengths?strong:weak;
  const counts=new Map<string,number>();
  for(const error of errors){
    const name=errorTypeLabel(error.type);
    counts.set(name,(counts.get(name)??0)+error.count);
  }
  const total=errors.reduce((sum,row)=>sum+row.count,0);
  const segments=Array.from(counts).sort((a,b)=>b[1]-a[1]).map(([name,count],index,rows)=>{
    const start=rows.slice(0,index).reduce((sum,row)=>sum+row[1],0)*100/(total||1);
    const offset=start+count*100/(total||1);
    return {name,count,color:colors[index],stop:colors[index]+' '+start+'% '+offset+'%'};
  });
  return <div className="grid gap-4 md:gap-5 min-[1180px]:grid-cols-[7fr_5fr]">
    <Card className="min-w-0 rounded-[18px] border-primary/10 shadow-[0_5px_18px_rgba(20,97,88,0.055)] md:py-5">
      <CardHeader className="flex flex-wrap items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-[17px] font-bold md:text-lg"><FeatureIcon name="graph" className="size-6 md:size-7"/><UiLabel>知识点掌握度</UiLabel></CardTitle>
        <div className="flex rounded-full bg-muted/70 p-1 max-sm:w-full">
          {['薄弱知识点','优势知识点'].map((label,i)=><button key={label} type="button" aria-pressed={strengths===Boolean(i)}
            className="rounded-full px-3 py-1.5 text-[13px] text-muted-foreground aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-accent-foreground max-md:min-h-11 max-sm:flex-1"
            onClick={()=>setStrengths(Boolean(i))}><UiLabel>{label}</UiLabel></button>)}
        </div>
      </CardHeader>
      <CardContent>
        {!topics.length&&<p className="py-12 text-center text-sm text-muted-foreground"><UiLabel>暂无掌握度数据</UiLabel></p>}
        <ol className="divide-y">{topics.map((topic,i)=><li key={topic.kpId}
          className="grid min-h-11 grid-cols-[20px_minmax(0,1fr)_44px_auto] items-center gap-x-2 max-sm:gap-y-1 max-sm:py-1 sm:grid-cols-[20px_1fr_22%_44px_auto] text-sm tabular-nums">
          <span className="text-xs text-muted-foreground">{String(i+1).padStart(2,'0')}</span>
          <span className="min-w-0 break-all font-medium">{topic.kpName}</span>
          <div className="h-2 overflow-hidden rounded-full bg-primary/10 max-sm:col-start-2 max-sm:col-end-4 max-sm:row-start-2 max-sm:h-1.5"><div className="h-full rounded-full bg-primary/85" style={{width:Math.min(100,Math.max(0,topic.avgMastery))+'%'}}/></div>
          <strong className="text-right font-semibold">{topic.avgMastery}%</strong>
          <Link className="inline-flex min-h-8 max-md:min-h-11 max-sm:col-start-4 max-sm:row-span-2 max-sm:row-start-1 items-center gap-1 pl-2 text-[13px] font-medium text-primary hover:underline"
            href={'/teacher/assignments/new?auto_ai=1&ai_kp_id='+topic.kpId+(course?'&course_id='+course:'')}><UiLabel>出题</UiLabel><ArrowUpRight size={14}/></Link>
        </li>)}</ol>
      </CardContent>
    </Card>
    <Card className="min-w-0 rounded-[18px] border-primary/10 shadow-[0_5px_18px_rgba(20,97,88,0.055)] md:py-5">
      <CardHeader className="flex min-h-9 flex-wrap items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-[17px] font-bold md:text-lg"><FeatureIcon name="errors" className="size-6 md:size-7"/><UiLabel>错因分布</UiLabel></CardTitle>
        <span className="rounded-full bg-accent px-3 py-1 text-xs font-medium tabular-nums text-accent-foreground"><UiLabel>错题解决率</UiLabel> {resolved==null?'—':resolved+'%'}</span>
      </CardHeader>
      <CardContent className="flex flex-1 flex-wrap items-center justify-evenly gap-5">
        {total ? <>
          <div aria-hidden className="grid size-40 place-items-center rounded-full" style={{background:'conic-gradient('+segments.map(s=>s.stop).join(',')+')'}}>
            <div className="grid size-30 place-content-center rounded-full bg-card text-center">
              <b className="text-3xl font-semibold tabular-nums">{total}</b><span className="text-xs text-muted-foreground"><UiLabel>错题总数</UiLabel></span>
            </div>
          </div>
          <ul aria-label={uiText('共 '+total+' 道错题')} className="min-w-40 grow space-y-3 text-sm">
            {segments.map(s=><li key={s.name} className="flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{background:s.color}}/>{uiText(s.name)}
              <span className="ml-auto font-medium tabular-nums">{s.count} <UiLabel>题</UiLabel></span></li>)}
          </ul>
        </>:<p className="text-sm text-muted-foreground"><UiLabel>暂无错题数据</UiLabel></p>}
      </CardContent>
    </Card>
  </div>;
}
