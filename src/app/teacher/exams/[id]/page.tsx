'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { PageFrame, Toolbar, SearchField, MetricStrip } from '@/components/ui/workspace';
import { Button } from '@/components/ui/button';
import { AsyncState } from '@/components/ui/async-state';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { formatDateTime } from '@/lib/date';
import { questionTypeLabel } from '@/lib/labels';
import { ExamActions, type Exam } from '@/features/exams/exam-actions';

interface Info {
  exam:Exam & {question_scores:Record<number,number>};
  students:{id:number;real_name:string;class_name:string;username:string}[];
  questions:{id:number;question_type:string;content:string;options:{key:string;text:string}[]}[];
}
export default function ExamDetailPage(){
  const uiText=useUiText();
  const {id}=useParams<{id:string}>();
  const {data,error,refresh}=useWorkspaceData<Info>('/api/teacher/exams/'+id);
  const [query,setQuery]=useState('');
  if(error)return <AsyncState state="error" error={uiText(error)} onRetry={refresh}/>;
  if(!data)return <AsyncState state="loading"/>;
  const {exam,students,questions}=data;
  const visible=students.filter(s=>[s.real_name,s.class_name,s.username].join(' ').includes(query.trim()));
  return <PageFrame>
    <Toolbar>
      <Button asChild variant="outline"><Link href="/teacher/exams"><UiLabel>返回列表</UiLabel></Link></Button>
      <div className="mr-auto min-w-0">
        <h1 className="break-all text-lg font-semibold">{exam.title}</h1>
        <p className="text-xs text-muted-foreground">{exam.course_name} · <UiLabel>{exam.grades_published?'成绩已公布':'成绩未公布'}</UiLabel></p>
      </div>
      <ExamActions exam={exam} refresh={refresh}/>
    </Toolbar>
    <MetricStrip items={[
      {label:'开考时间',value:<span className="block text-base">{formatDateTime(exam.start_at)}</span>},
      {label:'截止时间',value:<span className="block text-base"><UiLabel>{exam.end_at?formatDateTime(exam.end_at):'按时长截止'}</UiLabel></span>},
      {label:exam.time_mode==='window'?'个人时长':'定时考试',value:exam.duration+' 分钟'},
      {label:'满分',value:exam.total_score},
    ]}/>
    {exam.description && <p className="whitespace-pre-wrap break-all text-sm">{exam.description}</p>}
    <Tabs defaultValue="roster" className="gap-4">
      <TabsList><TabsTrigger value="roster"><UiLabel>报考名单 ·</UiLabel> {students.length}</TabsTrigger><TabsTrigger value="paper"><UiLabel>试卷预览 ·</UiLabel> {questions.length}</TabsTrigger></TabsList>
      <TabsContent value="roster" className="overflow-hidden rounded-xl border bg-card">
        <div className="border-b p-3"><SearchField placeholder={uiText("搜索考生、账号或班级")} value={query} onChange={e=>setQuery(e.target.value)}/></div>
        <ul className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {visible.map(s=><li key={s.id} className="flex items-center gap-3 rounded-lg bg-muted/60 p-3 text-sm">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 font-medium text-primary">{s.real_name[0]}</span>
            <span className="break-all">{s.real_name}<span className="block text-xs text-muted-foreground">{s.username} · {s.class_name}</span></span>
          </li>)}
        </ul>
        {!visible.length&&<AsyncState state="empty" minHeight="min-h-48" emptyTitle="暂无匹配考生"/>}
      </TabsContent>
      <TabsContent value="paper">
        <ol className="divide-y rounded-xl border bg-card">
          {questions.map((q,i)=><li key={q.id} className="space-y-2 break-all p-4 text-sm">
            <div className="flex justify-between font-medium"><span><UiLabel>第</UiLabel> {i+1} <UiLabel>题 ·</UiLabel> <UiLabel>{questionTypeLabel(q.question_type)}</UiLabel></span>{exam.question_scores?.[q.id]} <UiLabel>分</UiLabel></div>
            <p className="whitespace-pre-wrap">{q.content}</p>
            {q.options.map(o=><p className="text-muted-foreground" key={o.key}>{o.key}. {o.text}</p>)}
          </li>)}
        </ol>
      </TabsContent>
    </Tabs>
  </PageFrame>;
}
