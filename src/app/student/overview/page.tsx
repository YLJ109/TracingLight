'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiFetch } from '@/lib/api-fetch';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { ProfileExams } from '@/features/learning/profile-exams';
import { ProfileHistory } from '@/features/learning/profile-history';
import { ProfilePanels } from '@/features/learning/profile-panels';
import { rankDisplay } from '@/features/learning/profile-metrics';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { DashboardSkeleton } from '@/components/ui/dashboard-skeleton';
import DiscussionZone from '@/components/discussion-zone';
import { type Archive } from '@/features/learning/use-profile-charts';
import { Button } from '@/components/ui/button';
import { ChoiceField, MetricStrip, PageFrame } from '@/components/ui/workspace';
import { cn } from '@/lib/utils';
import { BarChart3, BookOpen, CalendarDays, ChevronRight, Clock, GraduationCap, Loader2, MessagesSquare, Target, TrendingUp } from 'lucide-react';
const TABS = [
  { key: 'homework', label: '作业表现', icon: BarChart3 },
  { key: 'exam', label: '考试表现', icon: GraduationCap },
  { key: 'ability', label: '能力画像', icon: Target },
  { key: 'behavior', label: '学习行为', icon: Clock },
  { key: 'stability', label: '稳定性', icon: TrendingUp },
  { key: 'growth', label: '成长时间线', icon: CalendarDays },
  { key: 'profile', label: '基础与课程', icon: BookOpen },
  { key: 'discussion', label: '讨论区', icon: MessagesSquare },
];

export default function StudentDashboard() {
  return <Suspense fallback={<DashboardSkeleton/>}><Dashboard/></Suspense>;
}

function Dashboard() {
  const uiText=useUiText();
  const params=useSearchParams();
  const courseId=params.get('course_id') || 'all';
  const tab=TABS.find(item=>item.key===params.get('tab'))?.key??'homework';
  function change(key:string,value:string) {
    const url=new URL(window.location.href);
    if (value==='all') url.searchParams.delete(key);
    else url.searchParams.set(key,value);
    window.history.replaceState(null,'',url);
  }
  function setCourseId(id:string) {
    if(id===courseId) return;
    setCourse(null);
    setRefreshing(true);
    change('course_id',id);
  }
  const [profile, setProfile] = useState<Archive | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [retry,setRetry] = useState(0);
  const [failed,setFailed] = useState(false);
  const [course,setCourse] = useState<Archive['courseData']>(null);
  const needsArchive=!profile && courseId!=='all';
  useEffect(()=>{
    const request = new AbortController();
    setCourse(null);
    setRefreshing(true);
    setFailed(false);
    const query = courseId==='all'||needsArchive?'':'?course_id='+encodeURIComponent(courseId);
    apiFetch('/api/student/profile'+query,{signal:request.signal})
      .then(r=>r.json())
      .then(data=>{
        if(!data.success || !data.data) throw new Error();
        if(request.signal.aborted) return;
        // Only courseData belongs in the scoped summary. Keep the global tabs consistent.
        if(!query) setProfile(data.data);
        setCourse(data.data.courseData);
      })
      .catch(()=>{if(!request.signal.aborted) setFailed(true);})
      .finally(()=>{
        if(!request.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return ()=>request.abort();
  },[courseId,retry,needsArchive]);

  if (loading) return <DashboardSkeleton/>;
  if (!profile) return <Card className="items-center py-12"><p role="alert"><UiLabel>学情加载失败</UiLabel></p><Button onClick={()=>setRetry(v=>v+1)}><UiLabel>重试</UiLabel></Button></Card>;

  const { student, indicators } = profile;
  const findInd = (key: string) => indicators.find((i) => i.key === key);

  const mt = profile.masteryTiers;

  const weak = course?.weakKps ?? profile.weakTop10;
  const scope=course?'?course_id='+courseId:'';
  const invalid=courseId!=='all' && !profile.courses.some(c=>String(c.id)===courseId);
  return (
    <PageFrame>
      <div className="flex flex-wrap items-center gap-3">
        <Avatar className="size-11">
          {student.avatar_url && <AvatarImage src={student.avatar_url} alt=""/>}
          <AvatarFallback className="bg-primary/10 font-semibold text-primary">{student.real_name?.slice(0,1)}</AvatarFallback>
        </Avatar>
        <div className="mr-auto min-w-0 flex-1 [overflow-wrap:anywhere]">
          <h1 className="flex flex-wrap items-center gap-2 text-base font-semibold">{student.real_name}
            <Badge variant="outline" className={levelBadgeMap[student.student_level || '']}><UiLabel>{levelLabelMap[student.student_level || ''] || '学生'}</UiLabel></Badge>
          </h1>
          <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {student.className && <span>{student.className}</span>}
            <span>{profile.courses.length} <UiLabel>门课程</UiLabel></span>
            <span><UiLabel>班级排名</UiLabel> <span className="whitespace-nowrap">{rankDisplay(student.classRank,student.classTotal)}</span></span>
          </p>
        </div>
        <Button asChild variant="outline" className="max-md:min-h-11"><Link href="/student/learn"><UiLabel>今日学习</UiLabel><ChevronRight/></Link></Button>
      </div>
      <section className="scroll-mt-3 space-y-3" id="course-summary" aria-label={uiText("课程概览")}>
        <div className="flex flex-wrap items-center gap-2">
          {profile.courses.length>0 && <ChoiceField label={uiText("查看课程")} className="min-w-0 flex-1 max-md:min-h-11 sm:max-w-64 [&_[data-slot=select-value]]:truncate"
            value={invalid?'':courseId} onChange={setCourseId} options={[
            {value:'all',label:'全部课程'},...profile.courses.map(c=>({value:String(c.id),label:c.name}))
          ]}/>}
          {refreshing && <Loader2 className="size-4 animate-spin"/>}
          <Button asChild className="max-md:min-h-11"><Link href={'/student/recommend'+scope}><UiLabel>学习建议</UiLabel><ChevronRight/></Link></Button>
        </div>
        {invalid ? <div role="alert"><UiLabel>该课程已不可用</UiLabel> <Button variant="outline" onClick={()=>setCourseId('all')}><UiLabel>查看全部课程</UiLabel></Button></div>
        : failed ? <div role="alert"><UiLabel>课程数据加载失败</UiLabel> <Button variant="outline" onClick={()=>setRetry(v=>v+1)}><UiLabel>重试</UiLabel></Button>
          {courseId!=='all' && <Button variant="ghost" onClick={()=>setCourseId('all')}><UiLabel>返回全部课程</UiLabel></Button>}</div>
        : refreshing ? <div className="h-24 animate-pulse rounded-xl bg-muted" role="status" aria-label={uiText("正在加载课程")}/>
        : courseId!=='all' && !course ? <p><UiLabel>暂无该课程的数据</UiLabel></p>
        : <>
          <MetricStrip items={course?[
            {label:'平均掌握率',value:course.avgMastery+'%'},
            {label:'已完成作业',value:course.completedCount},
            {label:'作业得分率',value:course.completedCount?course.avgScore+'%':'—'},
          ]:[
            {label:'平均掌握率',value:profile.avgMastery+'%'},
            {label:'作业完成率',value:(findInd('completionRate')?.value ?? 0)+'%'},
            {label:'按时提交率',value:(findInd('onTimeRate')?.value ?? 0)+'%'},
            {label:'薄弱知识点',value:mt.weak},
            {label:'待复习错题',value:profile.pendingErrors}
          ]}/>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-primary/5 px-4 py-2 text-sm [overflow-wrap:anywhere]">
            <span className="inline-flex items-center gap-2 font-medium"><FeatureIcon name="light" className="size-6"/><UiLabel>建议复习</UiLabel></span>
            {weak.slice(0,3).map((kp,i)=><span key={i}>{kp.name} <span className="tabular-nums text-amber-700">{kp.masteryRate}%</span></span>)}
            {!weak.length && <span><UiLabel>暂无薄弱知识点</UiLabel></span>}
            <Link className="ml-auto inline-flex min-h-9 items-center gap-1 font-medium text-primary max-md:min-h-11" href={'/student/knowledge-graph'+scope}><UiLabel>知识图谱</UiLabel><ChevronRight className="size-4"/></Link>
          </div>
          {!!course?.trend.length && <div className="flex flex-wrap gap-4 text-sm text-muted-foreground"><UiLabel>作业得分率</UiLabel>
            {course.trend.map((t,i)=><span key={i}>{t.week} <b>{t.avgScore}%</b></span>)}
          </div>}
        </>}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold"><UiLabel>综合学情</UiLabel></h2>
        <div className="flex flex-wrap gap-x-3 text-sm text-primary [&_a]:inline-flex [&_a]:min-h-9 [&_a]:items-center max-md:[&_a]:min-h-11">
          <Link href="/student/assignments"><UiLabel>我的作业</UiLabel></Link><Link href={'/student/errors'+scope}><UiLabel>错题本</UiLabel></Link>
          <Link href="/student/assistant"><UiLabel>课程答疑</UiLabel></Link>
        </div>
      </div>
      <nav aria-label={uiText("综合学情")} className="grid grid-cols-4 gap-1 rounded-xl border bg-card p-1.5 shadow-xs lg:grid-cols-8">
        {TABS.map(({key,label,icon:Icon},i)=>
          <button key={key} aria-label={uiText(label)} aria-pressed={tab===key} onClick={()=>change('tab',key)}
            className={cn('inline-flex min-h-10 max-md:min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-medium',
              tab===key?'bg-accent text-primary':'text-muted-foreground hover:bg-muted hover:text-foreground')}>
            <Icon className="hidden size-4 2xl:block"/>
            <span className="sm:hidden"><UiLabel>{['作业','考试','能力','行为','稳定性','成长','课程','讨论'][i]}</UiLabel></span>
            <span className="hidden sm:inline"><UiLabel>{label}</UiLabel></span>
          </button>)}
      </nav>
      {courseId!=='all' && tab!=='discussion' && <p className="text-xs text-muted-foreground"><UiLabel>下方分析汇总全部课程。</UiLabel></p>}
      <ProfilePanels profile={profile} tab={tab}/>
      {tab==='exam'&&<ProfileExams profile={profile}/>}
      <ProfileHistory profile={profile} tab={tab} courseId={courseId} setCourseId={id=>{
        setCourseId(id);
        document.getElementById('course-summary')?.scrollIntoView();
      }}/>
      {/* —— 讨论区 —— */}
      {tab === 'discussion' && (
        <DiscussionZone courses={profile.courses} activeCourseId={courseId} />
      )}
    </PageFrame>
  );
}

const levelLabelMap: Record<string, string> = {
  'top': '学霸层',
  'medium': '勤奋中等层',
  'weak': '提升层',
  '全优层': '全优层',
  '学霸层': '学霸层',
  '勤奋中等层': '勤奋中等',
  '提升层': '提升层',
};
const levelBadgeMap: Record<string, string> = {
  'top': 'border-blue-200 text-blue-700 bg-blue-50',
  'medium': 'border-yellow-200 text-yellow-700 bg-yellow-50',
  'weak': 'border-red-200 text-red-700 bg-red-50',
  '全优层': 'border-amber-200 text-amber-700 bg-amber-50',
  '学霸层': 'border-blue-200 text-blue-700 bg-blue-50',
  '勤奋中等层': 'border-yellow-200 text-yellow-700 bg-yellow-50',
  '提升层': 'border-red-200 text-red-700 bg-red-50',
};
