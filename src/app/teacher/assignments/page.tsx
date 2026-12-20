'use client';
import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { CourseContext } from '@/components/course-context';
import { AssignmentFilters } from '@/features/assignments/list-filters';
import { StudentSummary } from './student-summary';
import { levelLabels } from './student-levels';
import { apiFetch } from '@/lib/api-fetch';
import type { StudentStat } from '@/lib/assignment-stats';
import { useGradingRecovery } from '@/lib/use-grading-recovery';

import { useState,useEffect,useCallback,useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AsyncState } from '@/components/ui/async-state';
import { PhaseBadge, type AssignmentTiming, displayPhase, phaseLabels } from '@/features/assignments/phase';
import { Button } from '@/components/ui/button';
import { Tabs,TabsList,TabsTrigger } from '@/components/ui/tabs';
import { Plus,Loader2,Ellipsis } from 'lucide-react';
import { Dialog,DialogContent,DialogDescription,DialogTitle,DialogTrigger } from '@/components/ui/dialog';

interface AssignmentItem extends AssignmentTiming {
  id: number;
  title: string;
  course: { id: number; name: string } | null;
  course_id: number;
  question_ids: number[];
  question_count: number;
  is_lab_report?: boolean;
  total_score: number;
  full_score?: number;
  start_time: string;
  end_time: string;
  status: string;
  submitted_count: number;
  graded_count: number;
  grades_published: boolean|null;
  total_students: number;
  avg_score: number;
  student_stats: StudentStat[];
}

interface CourseItem { id: number; name: string; }

const groups=['待批改','待公布','进行中','未开始','草稿','已结束'] as const;
function nextAction(work:AssignmentItem) {
  const phase=displayPhase(work);
  if(phase==='draft') return '草稿';
  if(phase==='scheduled') return '未开始';
  if(work.submitted_count>work.graded_count) return '待批改';
  if(work.graded_count>0&&!work.grades_published) return '待公布';
  return phase==='closed'?'已结束':'进行中';
}

export default function TeacherAssignments() {
  return <CourseContext view={CourseView}/>;
}

function CourseView({initialCourse}:{initialCourse:string}) {
  const uiText=useUiText();
  const router = useRouter();
  const reports=useSearchParams().get('lab')==='1';
  const [query,setQuery]=useState('');
  const [mounted, setMounted] = useState(false);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'list' | 'student'>('list');

  // Filters
  const [filterCourseId, setFilterCourseId] = useState<string>(initialCourse);
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [expandedAsgn, setExpandedAsgn] = useState<number | null>(null);

  useEffect(() => { setMounted(true); }, []);

  const activeRequest = useRef<AbortController | null>(null);
  const [loadError, setLoadError] = useState(false);
  const fetchAssignments = useCallback(async () => {
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    setLoading(true);
    setLoadError(false);
    try {
      const params = new URLSearchParams();
      if (filterCourseId) params.set('course_id', filterCourseId);
      const res = await apiFetch(`/api/teacher/assignments?${params}`, { signal: request.signal });
      const data = await res.json();
      if (request.signal.aborted) return;
      if (!res.ok || !data.success || !Array.isArray(data.data)) throw new Error('作业列表加载失败');
      setAssignments(data.data);
      setCourses(data.courses || []);
    } catch {
      if (!request.signal.aborted) setLoadError(true);
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [filterCourseId]);

  useEffect(() => {
    void fetchAssignments();
    return () => activeRequest.current?.abort();
  }, [fetchAssignments]);

  const remaining = useGradingRecovery(fetchAssignments);
  if (!mounted) return null;

  const visible=assignments.filter(work=>(!!work.is_lab_report===reports) && (!filterStatus || displayPhase(work)===filterStatus) && (work.title+' '+(work.course?.name??'')).toLowerCase().includes(query.trim().toLowerCase()));
  const byAction=groups.map(label=>({label,items:visible.filter(work=>nextAction(work)===label)})).filter(group=>group.items.length);

  return (
    <div className="space-y-4">
      <nav aria-label={uiText('作业类型')} className="flex gap-4 border-b">
        {[false,true].map(lab=>{
          const params=new URLSearchParams();
          if(filterCourseId)params.set('course_id',filterCourseId);
          if(lab)params.set('lab','1');
          return <Link key={String(lab)} aria-current={lab===reports?'page':undefined} className="border-b-2 border-transparent py-2.5 text-sm text-muted-foreground aria-[current=page]:border-primary aria-[current=page]:font-semibold aria-[current=page]:text-primary"
            href={'/teacher/assignments'+(params.size?'?'+params:'')}><UiLabel>{lab?'实验报告':'普通作业'}</UiLabel></Link>;
        })}
      </nav>

      {remaining>0&&<p className="flex items-center gap-2 text-sm text-primary" role="status">
        <Loader2 className="size-4 animate-spin"/><UiLabel>正在批改，剩余</UiLabel> {remaining} <UiLabel>项任务</UiLabel>
      </p>}
      <AssignmentFilters query={query} onQuery={setQuery}
        course={{value:filterCourseId || 'all', onChange:v=>setFilterCourseId(v==='all'?'':v),
          options:[{value:'all',label:'全部课程'},...courses.map(c=>({value:String(c.id),label:c.name}))]}}
        status={{value:filterStatus || 'all', onChange:v=>setFilterStatus(v==='all'?'':v),
          options:Object.entries({all:'全部状态',...phaseLabels}).map(([value,label])=>({value,label}))}}
        onReset={()=>{setQuery('');setFilterCourseId('');setFilterStatus('');}}>
        <Tabs value={viewMode} onValueChange={v => setViewMode(v as 'list' | 'student')} className="max-md:flex-1">
          <TabsList className="max-md:h-auto max-md:w-full max-md:[&>button]:h-11 max-md:[&>button]:px-1">
            <TabsTrigger value="list"><UiLabel>作业视图</UiLabel></TabsTrigger>
            <TabsTrigger value="student"><UiLabel>学生视图</UiLabel></TabsTrigger>
          </TabsList>
        </Tabs>
        <Button className="max-md:gap-1" onClick={() => router.push('/teacher/assignments/'+(reports?'lab-report':'new')+(filterCourseId?'?course_id='+filterCourseId:''))}><Plus /><UiLabel>{reports?'发布实验报告':'新建作业'}</UiLabel></Button>
      </AssignmentFilters>

      {/* Loading */}
      {loading ? (
        <AsyncState state="loading"/>
      ) : loadError ? (
        <div role="alert" className="py-8 text-center"><UiLabel>作业加载失败</UiLabel> <Button variant="outline" onClick={fetchAssignments}><UiLabel>重试</UiLabel></Button></div>

      ) : !visible.length ? <AsyncState state="empty" emptyTitle="没有匹配的作业" emptyDescription="请调整搜索或筛选条件"/> :
      viewMode==='student'?<div className="space-y-3"><StudentSummary assignments={visible}/></div>:
      byAction.map(({label,items})=>
        <section key={label} className="overflow-hidden rounded-xl border bg-card">
          <header className="flex items-center gap-2 border-b bg-muted/45 px-4 py-3">
            <h2 className="font-semibold"><UiLabel>{label}</UiLabel></h2>
            <span className="rounded-md border bg-card px-1.5 text-xs tabular-nums text-muted-foreground">{items.length}</span>
          </header>
          <ul className="divide-y">{items.map(work=>{
            const url='/teacher/assignments/'+work.id;
            const expanded=expandedAsgn===work.id;
            const waiting=work.submitted_count-work.graded_count;
            const action=label==='待批改'?'批改 · '+waiting:label==='待公布'?'核对并公布':label==='进行中'?'查看进度':'查看详情';
            const first=work.student_stats.find(row=>row.status==='submitted');
            const target=label==='待批改'?url+'/grade'+(first?'?studentId='+first.studentId:''):label==='进行中'?url+'/monitor':url;
            const course=work.course?.name??courses.find(c=>c.id===work.course_id)?.name;
            return <li key={work.id} className="px-4 py-3 text-sm">
              <div className="grid min-w-0 items-center gap-x-4 gap-y-2 lg:grid-cols-[minmax(0,1fr)_10rem_auto]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link className="break-all font-semibold hover:text-primary" href={url}>{work.title}</Link>
                    {label!==phaseLabels[displayPhase(work)]&&<PhaseBadge work={work}/>}
                  </div>
                  <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                    {course&&<span className="break-all">{course}</span>}
                    <span><UiLabel>截止</UiLabel> {new Date(work.end_time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</span>
                  </p>
                </div>
                <div className="text-[13px] tabular-nums text-muted-foreground">
                  <UiLabel>已交</UiLabel> {work.submitted_count}/{work.total_students} <UiLabel>· 已批</UiLabel> {work.graded_count}
                  {label!=='已结束'&&<div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary" style={{width:(work.total_students?100*work.submitted_count/work.total_students:0)+'%'}}/>
                  </div>}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1 max-lg:[&_button]:h-11 max-lg:[&_a]:h-11">
                  <Button size="sm" variant="ghost" aria-expanded={expanded} onClick={()=>setExpandedAsgn(expanded?null:work.id)}><UiLabel>{expanded?'收起':'学生'}</UiLabel></Button>
                  <Dialog>
                    <DialogTrigger asChild>
                      <Button size="icon-sm" className="max-lg:w-11" aria-label={uiText('更多操作 '+work.title)} variant="ghost"><Ellipsis/></Button>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-sm">
                      <DialogTitle className="break-all pr-8">{work.title}</DialogTitle>
                      <DialogDescription>{work.question_count} <UiLabel>题 ·</UiLabel> {work.full_score??work.total_score} <UiLabel>分 · 得分率</UiLabel> {work.graded_count?work.avg_score+'%':'—'}</DialogDescription>
                      <div className="grid gap-2 [&_a]:h-11">
                        <Button variant="outline" asChild><Link href={url}><UiLabel>详情</UiLabel></Link></Button>
                        <Button variant="outline" asChild><Link href={url+'/monitor'}><UiLabel>监控</UiLabel></Link></Button>
                        <Button variant="outline" asChild><Link href={url+'/peer-review'}><UiLabel>互评</UiLabel></Link></Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                  <Button size="sm" className="min-w-24 max-lg:ml-auto" variant={label==='待批改'?'default':'outline'} asChild>
                    <Link href={target}><UiLabel>{action}</UiLabel></Link>
                  </Button>
                </div>
              </div>
              {expanded&&<div className="mt-3 grid gap-x-4 border-t pt-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                {work.student_stats.map(row=><Link className="flex items-center justify-between gap-2 rounded-md p-2 hover:bg-muted max-md:min-h-11"
                  key={row.studentId} href={'/teacher/students/'+row.studentId}>
                  <span>{row.studentName} <small className="text-muted-foreground"><UiLabel>{levelLabels[row.studentLevel]?.label}</UiLabel></small></span>
                  <span className="text-xs text-primary"><UiLabel>{row.status==='completed'?row.avgScore+'%':row.status==='submitted'?'待批改':'未提交'}</UiLabel></span>
                </Link>)}
              </div>}
            </li>;
          })}</ul>
        </section>)}
    </div>
  );
}
