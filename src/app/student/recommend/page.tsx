'use client';

import { formatLocaleDate } from '@/lib/date';
import { Label as UiLabel, useLocale } from '@/i18n/locale';
import { taskSurface } from '@/features/learning/student-task-styles';
import { cn } from '@/lib/utils';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { Suspense } from 'react';
import Link from 'next/link';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { ChoiceField, PageFrame } from '@/components/ui/workspace';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { StudyPlanPanel } from '@/components/study-plan-panel';
import { Analysis } from './analysis';
import { Topics, type RecommendData } from './topics';

export default function RecommendPage() {
  return <Suspense fallback={<p role="status"><UiLabel>正在加载推荐…</UiLabel></p>}><Recommendations/></Suspense>;
}

function Recommendations() {
  const { locale, ui: uiText }=useLocale();
  const relativeTime = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const examCountdown = (days: number) => locale === "mn-Mong"
    ? days === 0 ? uiText("今天") : days + " " + uiText("天后")
    : relativeTime.format(days, "day");
  const router=useRouter();
  const pathname=usePathname();
  const search=useSearchParams();
  const tab=search.get('tab');
  const activeTab=tab==='mastery' || tab==='weak' || tab==='plan' ? tab : 'overview';
  const scope=search.get('course_id');
  const {data:result,error,refresh}=useWorkspaceData<{data:RecommendData}>('/api/student/recommend');
  const data=result?.data;
  const courses=data?.courses.filter(c=>!scope || String(c.id)===scope)??[];
  function change(key:string,value:string) {
    const params=new URLSearchParams(search.toString());
    if(value==='all') params.delete(key);
    else params.set(key,value);
    router.replace(pathname+'?'+params,{scroll:false});
  }
  const showTab=(value:string)=>change('tab',value);
  return <PageFrame>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <nav className={cn(taskSurface,"grid flex-1 grid-cols-4 p-1 sm:flex-none")} aria-label={uiText("个性化推荐")}>
        {([['overview','总览'],['mastery','知识掌握'],['weak','薄弱分析'],['plan','学习规划']] as const).map(([key,label])=>
          <button key={key} onClick={()=>showTab(key)} aria-pressed={activeTab===key}
            className="min-h-11 rounded-full text-sm font-medium text-muted-foreground hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary sm:min-h-9 sm:px-4">
            <UiLabel>{label}</UiLabel></button>)}
      </nav>
      {activeTab!=='plan' && data && data.courses.length>1 && <ChoiceField label={uiText("推荐课程")} value={scope??'all'}
        options={[{value:'all',label:'全部课程'},...data.courses.map(c=>({value:String(c.id),label:c.name}))]}
        className="min-w-0 max-sm:w-full max-sm:min-h-11 sm:w-52 [&_[data-slot=select-value]]:truncate"
        onChange={value=>change('course_id',value)}/>}
    </div>
    {activeTab==='plan'? <StudyPlanPanel/> : error ? <p role="alert"><UiLabel>{error}</UiLabel> <Button variant="outline" onClick={refresh}><UiLabel>重试</UiLabel></Button></p>
      : !data ? <div role="status" className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin"/><UiLabel>正在加载推荐…</UiLabel></div>
      : !courses.length ? <div className={cn(taskSurface,"space-y-3 p-6 text-center text-sm")}>
          <p><UiLabel>{scope?'该课程已不可用':'暂无可推荐的课程'}</UiLabel></p>
          {scope && <Button variant="outline" onClick={()=>change('course_id','all')}><UiLabel>查看全部课程</UiLabel></Button>}
        </div>
      : activeTab==='mastery' ? courses.map(course=>{
        const points=data.masteryByCourse[course.id]??[];
        return <section key={course.id} className={taskSurface}>
          <header className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
            <h2 className="flex min-w-0 items-center gap-2 font-semibold [overflow-wrap:anywhere]"><FeatureIcon name="course" className="size-6 shrink-0"/>{course.name}</h2>
            {points.length>0 && <span className="text-sm text-muted-foreground">{points.length} <UiLabel>个已测知识点 · 平均掌握度</UiLabel> {Math.round(points.reduce((n,p)=>n+p.mastery,0)/points.length)}%</span>}
          </header>
          {!points.length && <p className="p-4 text-sm text-muted-foreground"><UiLabel>暂无已测知识点</UiLabel></p>}
          <div className="grid gap-x-8 px-4 md:grid-cols-2">{points.map(p=>
            <Link key={p.id} href={'/student/knowledge-graph?course_id='+p.courseId+'&focus_kp='+p.id}
              className="flex min-w-0 items-center gap-3 border-b py-4 text-sm last:border-0 hover:text-primary">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{p.name}
                {p.errorCount>0 && <span className="ml-2 text-xs text-muted-foreground"><UiLabel>错题</UiLabel> {p.errorCount} <UiLabel>道</UiLabel></span>}</span>
              <span className={'text-xs '+(p.level==='strong'?'text-emerald-700':'text-amber-700')}>
                <UiLabel>{p.level==='strong'?'已掌握':p.level==='medium'?'需加强':'薄弱'}</UiLabel></span>
              <span className="w-10 text-right font-semibold tabular-nums">{p.mastery}%</span>
            </Link>)}</div>
        </section>;
      }) : <>
        <Topics data={data} details={activeTab==='weak'} refresh={refresh} showTab={showTab} courseId={scope?Number(scope):undefined}/>
        {activeTab==='overview' && !scope && <>
          {data.upcomingExams.length>0 && <section className={cn(taskSurface,"px-4 py-3")}>
            <h2 className="mb-1 flex items-center gap-2 font-semibold"><FeatureIcon name="calendar" className="size-6"/><UiLabel>近期考试</UiLabel></h2>
            {data.upcomingExams.map(e=><div key={e.id} className="flex flex-wrap justify-between gap-2 border-b py-3 text-sm last:border-0 [overflow-wrap:anywhere]">
              <span>{e.title} · {e.location || uiText('地点待定')}</span>
              <span className={e.daysUntil<=3?'text-amber-700':'text-muted-foreground'}>{formatLocaleDate(e.examDate, locale)} · {examCountdown(e.daysUntil)}</span>
            </div>)}
          </section>}
          <Analysis data={data}/>
          {data.aiInsights.length>0 && <section className={cn(taskSurface,"grid gap-3 p-4 md:grid-cols-2")}>
            <h2 className="flex items-center gap-2 font-semibold md:col-span-2"><FeatureIcon name="notification" className="size-6"/><UiLabel>学习提醒</UiLabel></h2>
            {data.aiInsights.map((item,index)=><div key={index} className="space-y-1 text-sm [overflow-wrap:anywhere]">
              <h3 className="font-medium"><UiLabel>{item.title}</UiLabel></h3><p className="text-muted-foreground"><UiLabel>{item.detail}</UiLabel></p>
            </div>)}
          </section>}
        </>}
        {scope && <Button asChild variant="outline"><Link href={'/student/overview?course_id='+scope}><UiLabel>查看课程学情</UiLabel></Link></Button>}
      </>}
  </PageFrame>;
}
