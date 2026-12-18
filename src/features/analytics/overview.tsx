import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { Card,CardHeader,CardTitle,CardContent } from '@/components/ui/card';
import { SearchField, MetricStrip } from '@/components/ui/workspace';
import { Table,TableHeader,TableBody,TableHead,TableRow,TableCell } from '@/components/ui/table';
import { TeachingInsights } from './teaching-insights';
import type { Analytics } from './types';

const levels=[
  {key:'top',name:'学霸层',color:'#5274bb'},
  {key:'medium',name:'中等层',color:'#08786f'},
  {key:'weak',name:'提升层',color:'#cb8730'},
];

export function Overview({data,course}:{data:Analytics;course:string}) {
  const uiText=useUiText();
  const [query,setQuery]=useState('');
  const {readingStats:reading,levelDistribution,students}=data;
  const minutes=Math.round(reading.totalReadonlySeconds/60);
  const visible=students.filter(s=>s.name.toLowerCase().includes(query.trim().toLowerCase()));
  const count=levels.reduce((sum,l)=>sum+levelDistribution[l.key],0);
  return <div className="space-y-4 md:space-y-5">
    <TeachingInsights weak={data.weakKnowledgePoints} strong={data.strongKnowledgePoints}
      errors={data.errorTypeDistribution} resolved={data.overview.errorResolutionRate} course={course}/>
    <div className="grid items-start gap-4 md:gap-5 min-[1180px]:grid-cols-[7fr_5fr]">
      <Card className="min-w-0 rounded-[18px] border-primary/10 shadow-[0_5px_18px_rgba(20,97,88,0.055)] md:py-5">
        <CardHeader><CardTitle className="flex items-center gap-2 text-[17px] font-bold md:text-lg"><FeatureIcon name="chart" className="size-6 md:size-7"/><UiLabel>学生层级分布</UiLabel></CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            {levels.map(l=>levelDistribution[l.key]>0 && <span key={l.key}
              style={{background:l.color,flex:levelDistribution[l.key]}}/>)}
          </div>
          <dl className="grid grid-cols-3 divide-x">
            {levels.map(({key,name,color})=><div key={key} className="pl-3 first:pl-0">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="size-2 rounded-full" style={{background:color}}/>{uiText(name)}
              </dt>
              <dd className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-xl font-bold tabular-nums">{levelDistribution[key]}
                <span className="text-xs font-normal text-muted-foreground">{count?Math.round(levelDistribution[key]/count*100)+'%':'—'}</span>
              </dd>
            </div>)}
          </dl>
        </CardContent>
        <CardHeader className="border-t pt-4"><CardTitle><UiLabel>班级横向对比</UiLabel></CardTitle></CardHeader>
        {!data.classBreakdown.length?<p className="px-4 text-sm text-muted-foreground"><UiLabel>暂无班级数据</UiLabel></p>:
          <Table className="min-w-[510px] [&_td]:px-3 [&_th]:px-3">
            <TableHeader><TableRow>{['班级','人数','得分率','参与率','错题','解决率'].map(l=><TableHead key={l}>{uiText(l)}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{data.classBreakdown.map(c=><TableRow key={c.classId}>
              <TableCell>{c.className}{c.grade && <p className="text-xs text-muted-foreground">{c.grade}</p>}</TableCell>
              <TableCell>{c.totalStudents}</TableCell><TableCell>{c.avgScore==null?'—':c.avgScore+'%'}</TableCell>
              <TableCell>{c.participationRate}%</TableCell><TableCell>{c.totalErrors}</TableCell>
              <TableCell>{c.totalErrors?c.errorResolutionRate+'%':'—'}</TableCell>
            </TableRow>)}</TableBody>
          </Table>}
      </Card>
      <Card className="min-w-0 rounded-[18px] border-primary/10 shadow-[0_5px_18px_rgba(20,97,88,0.055)] md:py-5">
        <CardHeader className="flex flex-wrap items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-[17px] font-bold md:text-lg"><FeatureIcon name="report" className="size-6 md:size-7"/><UiLabel>学生成绩列表</UiLabel></CardTitle>
          <SearchField placeholder={uiText("搜索学生姓名")} value={query} onChange={e=>setQuery(e.target.value)} className="w-44"/>
        </CardHeader>
        <CardContent className="max-h-64 divide-y overflow-y-auto">
          {visible.map(s=><Link key={s.id} href={'/teacher/students/'+s.id}
            className="flex items-center gap-3 py-3 text-sm hover:text-primary">
            <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
            <span className="text-xs text-muted-foreground">{uiText(levels.find(l=>l.key===s.level)?.name || '未分层')}</span>
            <span className="text-xs text-muted-foreground"><UiLabel>已完成</UiLabel> {s.completedAssignments} <UiLabel>次</UiLabel></span>
            <strong className="w-14 text-right tabular-nums">{s.completedAssignments?s.avgScore+'%':'—'}</strong>
            <ChevronRight className="size-4 text-muted-foreground"/>
          </Link>)}
          {!visible.length && <p className="py-4 text-center text-sm text-muted-foreground"><UiLabel>{query?'未找到学生':'暂无学生'}</UiLabel></p>}
        </CardContent>
      </Card>
    </div>
    <MetricStrip items={[
      {label:'已开始学习',value:reading.anytimeCount+' 人'},
      {label:'累计阅读',value:minutes+' 分钟'},
      {label:'材料完成记录',value:reading.completedMaterials+' / '+reading.totalMaterials},
      {label:'人均阅读',value:reading.anytimeCount?Math.round(minutes/reading.anytimeCount)+' 分钟':'—'},
    ]}/>
  </div>;
}
