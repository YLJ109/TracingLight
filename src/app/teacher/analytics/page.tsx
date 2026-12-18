"use client";

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { ClassReport } from '@/components/class-report';
import { apiFetch } from '@/lib/api-fetch';
import { useEffect,useState } from "react";
import { useRouter,useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Tabs,TabsContent,TabsList,TabsTrigger } from "@/components/ui/tabs";
import { AsyncState } from '@/components/ui/async-state';
import TeacherAnnouncementCard from "@/components/teacher-announcement-card";
import { ChevronDown, ClipboardCheck, MessagesSquare, Zap } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger, DialogDescription } from '@/components/ui/dialog';
import { ChoiceField } from '@/components/ui/workspace';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { TeachingInbox } from '@/features/analytics/teaching-inbox';
import { Overview } from '@/features/analytics/overview';
import { CommonIssues } from '@/features/analytics/common-issues';
import { DashboardCharts } from '@/features/analytics/dashboard-charts';
import type { Analytics, CommonIssuesData } from '@/features/analytics/types';

const tabs=[
  ['overview','学情概览','概览'],['heatmap','知识点掌握热力图','掌握度'],
  ['radar','能力维度雷达图','能力'],['trend','班级成绩趋势','趋势'],['ai','AI 共性问题','共性']
];

function TeachingSnapshot({overview}:{overview:Analytics['overview']}) {
  const uiText=useUiText();
  const mastery=overview.avgMasteryRate;
  const metrics=[
    {icon:'report',label:'平均得分率',value:overview.avgScore,unit:'%'},
    {icon:'work',label:'作业参与率',value:overview.participationRate,unit:'%'},
    {icon:'people',label:'学生人数',value:overview.totalStudents,unit:''},
  ] as const;
  return <dl aria-label={uiText("教学概况")} className="grid min-w-0 grid-cols-3 items-center gap-y-4 overflow-hidden rounded-[20px] border border-primary/10 bg-card pb-4 tabular-nums shadow-[0_6px_22px_rgba(20,97,88,0.055)] md:grid-cols-[1.45fr_repeat(3,minmax(0,1fr))] md:pb-0">
    <div className="col-span-3 flex items-center justify-between gap-4 bg-linear-to-r from-[#d0f6ef] to-[#e9faf5] px-5 py-4 text-[#075449] md:col-span-1 md:block md:px-6 md:py-5 dark:from-primary/15 dark:to-primary/5 dark:text-foreground">
      <dt className="flex items-center gap-2 text-[15px] font-semibold md:text-base">
        <FeatureIcon name="target" className="size-6 md:size-7"/><UiLabel>综合掌握率</UiLabel>
      </dt>
      <dd className="min-w-0 text-right text-[34px] font-bold leading-tight tracking-tight md:mt-1 md:text-left md:text-[40px]">
        {mastery==null?'—':<>{mastery}<span className="ml-0.5 text-[0.65em]">%</span></>}
        {mastery!=null&&<div aria-hidden className="mt-1.5 h-2 w-full min-w-24 overflow-hidden rounded-full bg-white/80 dark:bg-card">
          <div className="h-full rounded-full bg-primary" style={{width:Math.min(100,Math.max(0,mastery))+'%'}}/>
        </div>}
      </dd>
    </div>
    {metrics.map(({label,value,unit,icon})=><div key={label} className="min-w-0 px-1 text-center md:px-4">
      <dt className="flex flex-col items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground sm:text-sm lg:flex-row lg:gap-2">
        <FeatureIcon name={icon} className="size-6 md:size-7"/><UiLabel>{label}</UiLabel>
      </dt>
      <dd className="mt-1 break-all text-[22px] font-bold leading-tight tracking-tight md:mt-2 md:text-3xl">
        {value==null?'—':<>{value}<span className="ml-0.5 text-[0.7em]"><UiLabel>{unit}</UiLabel></span></>}
      </dd>
    </div>)}
  </dl>;
}

export default function AnalyticsPage() {
  const uiText=useUiText();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [data, setData] = useState<Analytics|null>(null);
  const [refreshing, setRefreshing] = useState(false); // 切换筛选维度时顶部细进度条，保留当前页面不刷新
  const [activeTab, setActiveTab] = useState("overview");
  // P2: 共性问题 + 临界生（AI 诊断）
  const [aiData, setAiData] = useState<CommonIssuesData|null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // 筛选维度：all / course / class
  const [dimension, setDimension] = useState<'all' | 'course' | 'class'>(
    searchParams.get('course_id') ? 'course' : 'all'
  );
  const [courseId, setCourseId] = useState<string>(searchParams.get('course_id') || '');
  const [classId, setClassId] = useState<string>('');
  const [retry,setRetry]=useState(0);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (dimension==='course' && courseId) params.set('course_id',courseId);
    if (dimension==='class' && classId) params.set('class_id',classId);
    setFailed(false);
    setRefreshing(true);
    apiFetch('/api/teacher/analytics?'+params,{signal:controller.signal})
      .then(async res=>{
        const result=await res.json();
        if (!res.ok || !result.success) throw new Error();
        if (!controller.signal.aborted) setData(result.data);
      })
      .catch(()=>{if(!controller.signal.aborted){setFailed(true);setData(null);}})
      .finally(()=>{if(!controller.signal.aborted){setRefreshing(false);}});
    return ()=>controller.abort();
  },[dimension,courseId,classId,retry]);

  useEffect(()=>{
    if (activeTab!=='ai' || dimension==='class' || aiData) return;
    const controller=new AbortController();
    setAiLoading(true);
    apiFetch('/api/teacher/analytics/common-issues'+(courseId?'?course_id='+encodeURIComponent(courseId):''),{signal:controller.signal})
      .then(res=>res.json()).then(result=>{if(result.success&&!controller.signal.aborted)setAiData(result.data);})
      .catch(()=>{if(!controller.signal.aborted)setAiData(null);})
      .finally(()=>{if(!controller.signal.aborted)setAiLoading(false);});
    return ()=>controller.abort();
  },[activeTab,courseId,dimension,aiData,retry]);

  if (!data) {
    return (
      <AsyncState state={failed?'error':'loading'} error={uiText("学情加载失败")} onRetry={()=>setRetry(n=>n+1)}/>
    );
  }


  const {overview,courses,classes}=data;
  const options=dimension==='course'?courses:classes;
  return <div className="space-y-4 md:space-y-5">
    <div className="flex flex-wrap items-center gap-2.5">
      <SegmentedControl label={uiText("统计范围")} className="w-full rounded-full border border-primary/10 bg-card/80 sm:w-auto [&_button]:rounded-full max-sm:[&_button]:h-11 max-sm:[&_button]:px-1 [&_button[aria-pressed=true]]:bg-accent [&_button[aria-pressed=true]]:text-accent-foreground [&_button[aria-pressed=true]]:shadow-none" value={dimension}
        options={[{value:'all',label:'全部'},{value:'course',label:'按课程'},{value:'class',label:'按班级'}] as const}
        onChange={d=>{
          if(d===dimension)return;
          setAiData(null);
          setCourseId(d==='course'?String(courses[0]?.id??''):'');
          setClassId(d==='class'?String(classes[0]?.id??''):'');
          setDimension(d);
        }}/>
      {dimension!=='all' && options.length>0 && <ChoiceField className="w-full sm:w-48"
        label={uiText(dimension==='course'?'选择课程':'选择班级')} value={courseId||classId}
        options={options.map(o=>({value:String(o.id),label:o.name}))}
        onChange={id=>{setAiData(null);if(dimension==='class')setClassId(id);else setCourseId(id);}}/>}
        <div className="grid w-full grid-cols-2 items-center gap-2 max-sm:[&_button]:h-11 sm:ml-auto sm:flex sm:w-auto sm:flex-wrap [&>button]:rounded-full">
          <TeacherAnnouncementCard courses={courses??[]} initialCourse={courseId}/>
          {dimension==='class' && classId && <ClassReport key={classId} classId={classId}/>}
          <Dialog>
            <DialogTrigger asChild><Button variant="outline"><UiLabel>课程操作</UiLabel><ChevronDown/></Button></DialogTrigger>
            <DialogContent className="sm:max-w-sm">
              <DialogTitle><UiLabel>课程操作</UiLabel></DialogTitle>
              <DialogDescription className="break-all">{courses.find(c=>String(c.id)===courseId)?.name||'进入课程后选择操作范围'}</DialogDescription>
              <div className="grid gap-2 [&_button]:h-11">
                <Button onClick={()=>router.push('/teacher/assignments/new?auto_ai=1'+(courseId?'&course_id='+courseId:''))}>
                  <Zap/><UiLabel>AI 布置作业</UiLabel>
                </Button>
                <Button variant="outline" onClick={()=>router.push('/teacher/courses'+(courseId?'/'+courseId:''))}>
                  <ClipboardCheck/><UiLabel>课堂活动</UiLabel>
                </Button>
                <Button variant="outline" onClick={()=>router.push('/teacher/discussion'+(courseId?'?course_id='+courseId:''))}>
                  <MessagesSquare/><UiLabel>讨论区</UiLabel>
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

    {dimension!=='all' && !options.length ? <p className="py-12 text-center text-muted-foreground"><UiLabel>暂无可选</UiLabel><UiLabel>{dimension==='course'?'课程':'班级'}</UiLabel></p> :
    <div className="space-y-5 md:space-y-6" aria-busy={refreshing}>
      {refreshing ? <AsyncState state="loading"/> : <>
      <TeachingSnapshot overview={overview}/>
      <TeachingInbox tasks={data.inbox}/>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-4">

        <TabsList className="grid h-auto w-full grid-cols-5 rounded-none border-b border-primary/10 bg-transparent p-0 lg:flex lg:justify-start lg:gap-5">
          {tabs.map(([key,label,short])=><TabsTrigger key={key} value={key} aria-label={uiText(label)}
            className="h-11 min-w-0 rounded-none border-0 border-b-2 px-1 text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-primary data-[state=active]:shadow-none lg:flex-none lg:text-[15px]">
            <span className="hidden lg:inline"><UiLabel>{label}</UiLabel></span><span className="lg:hidden"><UiLabel>{short}</UiLabel></span>
          </TabsTrigger>)}
        </TabsList>
        <TabsContent value="overview"><Overview data={data} course={courseId}/></TabsContent>
        <DashboardCharts data={data}/>
        <TabsContent value="ai" className="space-y-4">
          {dimension==='class'? <p className="py-12 text-center text-sm text-muted-foreground"><UiLabel>请切换到全部或按课程查看共性问题</UiLabel></p>
            : aiLoading?<AsyncState state="loading"/>:aiData?<CommonIssues aiData={aiData}/>
            :<AsyncState state="error" error={uiText("共性问题加载失败")} onRetry={()=>setRetry(n=>n+1)}/>}
        </TabsContent>
      </Tabs>
      </>}
    </div>}
  </div>;
}
