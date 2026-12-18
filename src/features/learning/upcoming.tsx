'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight, GraduationCap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/date';
import { attendanceRows } from '@/lib/classroom';
import { upcomingWork } from '@/lib/study-queue';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { remaining, type Session } from '@/hooks/use-attendance';

interface Assignment {
  id: number; title: string; course_name: string; end_time?: string | null;
  start_time?: string | null; status: string; is_submitted: boolean; grades_published: boolean;
}
interface Exam {
  id: number; title: string; course_name: string; state: string;
  start_at: string; attempt_deadline?: string | null; duration: number;
}
interface Attendance extends Session { courseName: string; signedAt: number | null }

type LearningTask = {title:string;count:number};
interface UpcomingProps {
  banner:ReactNode;
  recent:ReactNode;
  review?:LearningTask;
  practice?:LearningTask;
}

function taskTime(value:string, now:number, label:string) {
  const time = formatDateTime(value);
  const current = formatDateTime(now);
  const day = time.slice(0,10) === current.slice(0,10) ? '今天 ' + time.slice(11)
    : time.slice(0,5) === current.slice(0,5) ? time.slice(5) : time;
  return <span className="inline-block" title={time}><UiLabel>{day}</UiLabel> <UiLabel>{label}</UiLabel></span>;
}

export function Upcoming({banner,recent,review,practice}:UpcomingProps) {
  const uiText=useUiText();
  const roll = useWorkspaceData<{sessions: Attendance[]}>('/api/attendance', 15000);
  const work = useWorkspaceData<{data: Assignment[]}>('/api/student/assignments', 60000);
  const tests = useWorkspaceData<{exams: Exam[]}>('/api/student/exams', 30000);
  const [expanded,setExpanded] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const now = roll.now || tests.now || openedAt;
  const sources = [
    {name:'签到', ...roll}, {name:'考试', ...tests}, {name:'作业', ...work},
  ];
  const failed = sources.filter(source => source.error);
  const loading = sources.some(source => !source.data && !source.error);
  const pending = attendanceRows(roll.error ? [] : roll.data?.sessions ?? [], now).pending;
  const assignments = work.error ? [] : work.data?.data ?? [];
  const due = upcomingWork(assignments, now).filter(a =>
    a.status === 'returned' || !a.start_time || Date.parse(a.start_time) <= now);
  const exams = (tests.error ? [] : tests.data?.exams ?? [])
    .filter(e => e.state === 'in_progress' || e.state === 'open' ||
      (e.state === 'upcoming' && Date.parse(e.start_at) <= now + 48 * 3600000))
    .sort((a,b) => Number(b.state === 'in_progress') - Number(a.state === 'in_progress') ||
      Date.parse(a.start_at) - Date.parse(b.start_at));
  const feedback = assignments.filter(a => a.status === 'graded' && a.grades_published).slice(0,2);
  const examTasks = exams.map(e => ({
      id:'exam'+e.id, icon:'exam' as const, title:e.title,
      href:'/student/exams/'+e.id+(e.state === 'in_progress' ? '/take' : ''),
      note:<><UiLabel>考试 ·</UiLabel> {!e.title.includes(e.course_name) && e.course_name+' · '}
        {e.state === 'in_progress' && e.attempt_deadline
          ? taskTime(e.attempt_deadline,now,'交卷') : taskTime(e.start_at,now,'开考')}
      </>,
      action:e.state === 'in_progress' ? '继续考试' : e.state === 'open' ? '考前检查' : '查看安排',
      urgent:e.state !== 'upcoming',
  }));
  const rows = [
    ...pending.sort((a,b) => a.endsAt-b.endsAt).map(s => ({
      id:'sign'+s.id, icon:'classroom' as const, title:s.courseName, href:'/student/attendance',
      note:(s.coded ? '签到码' : '普通签到') + (s.located ? ' · 需定位' : '') + ' · 剩余 ' + remaining(s.endsAt,now),
      action:'去签到', urgent:true,
    })),
    ...examTasks.filter(e=>e.urgent),
    ...due.map(a => ({
      id:'work'+a.id, icon:'work' as const, title:a.title,
      href:'/student/assignments/'+a.id+(a.status === 'returned' ? '?redo=true' : ''),
      note:<><UiLabel>作业 ·</UiLabel> {!a.title.includes(a.course_name) && a.course_name+' · '}
        {a.status === 'returned' ? '教师已退回' : a.end_time ? taskTime(a.end_time,now,'截止') : '未设截止时间'}
      </>,
      action:a.status === 'returned' ? '去重做' : '去作答', urgent:a.status === 'returned',
    })),
    ...examTasks.filter(e=>!e.urgent),
    ...(review ? [{
      id:'review',icon:'errors' as const,title:review.title,href:'#daily-review',
      note:'到期错题 · 共 '+review.count+' 道待复习',action:'去复习',
    }] : []),
    ...(practice ? [{
      id:'practice',icon:'target' as const,title:practice.title,href:'#daily-practice',
      note:'薄弱专项 · 共 '+practice.count+' 个知识点',action:'去练习',
    }] : []),
  ];

  const compact = rows.length <= 2 && !failed.length;
  return <div className="@container/learn">
      <div className="mx-auto grid max-w-[620px] items-start gap-5 @min-[52rem]/learn:max-w-none @min-[52rem]/learn:grid-cols-[minmax(0,1.14fr)_minmax(0,1fr)] @min-[52rem]/learn:gap-x-7 @min-[52rem]/learn:grid-rows-[auto_1fr]">
        <div className={compact ? '@min-[52rem]/learn:row-span-2' : undefined}>{banner}</div>
        <div className={`min-w-0 space-y-4 @min-[52rem]/learn:col-start-2 @min-[52rem]/learn:row-start-1 ${compact ? '' : '@min-[52rem]/learn:row-span-2'}`}>
          <section aria-label={uiText("今日待办")} className="min-w-0">
            <header className="mb-1.5 flex min-h-11 items-center justify-between px-1">
              <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
                <UiLabel>今日待办</UiLabel>
                {!loading && !failed.length && <span className="inline-flex h-6 min-w-7 items-center justify-center rounded-full bg-[#c9f6e7] px-2 text-sm font-bold tabular-nums text-[#006252]">
                  {rows.length}
                </span>}
              </h2>
              {rows.length>3 && <Button className="min-h-11 gap-1 px-1 text-sm font-medium text-muted-foreground" variant="ghost"
                aria-controls="daily-tasks" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
                <UiLabel>{expanded ? '收起' : '全部'}</UiLabel><ChevronRight className={expanded ? '-rotate-90' : ''}/>
              </Button>}
            </header>
            {failed.map(item => <div key={item.name} role="alert" className="mb-2 flex items-center justify-between rounded-2xl bg-card px-4 py-2 text-sm shadow-sm">
              {item.name}<UiLabel>加载失败</UiLabel><Button variant="outline" onClick={item.refresh}><UiLabel>重试</UiLabel></Button>
            </div>)}
            {loading && <p role="status" className="p-4 text-sm text-muted-foreground"><UiLabel>正在更新待办…</UiLabel></p>}
            {!loading && !failed.length && !rows.length &&
              <p className="rounded-2xl bg-card p-4 text-sm text-muted-foreground shadow-sm"><UiLabel>暂无紧急任务，可以继续复习或阅读材料。</UiLabel></p>}
            <ul id="daily-tasks" className="space-y-2.5">
              {rows.slice(0, expanded ? rows.length : 3).map(row => <li key={row.id}>
                <Link href={row.href} className="group flex min-h-[4.5rem] items-center gap-2.5 rounded-2xl border border-border/40 bg-card px-3 py-3 shadow-[0_5px_18px_rgb(24_66_70/0.075)] transition-colors hover:border-primary/30 focus-visible:outline-primary sm:gap-3 sm:px-4">
                  <FeatureIcon name={row.icon} className="size-10 shrink-0 sm:size-11"/>
                  <div className="min-w-0 flex-1">
                    <div title={row.title} className="line-clamp-2 break-words text-[15px] font-semibold leading-5 sm:text-base">{row.title}</div>
                    <div className="mt-1 text-xs leading-[1.4] sm:text-[13px] tabular-nums text-muted-foreground [overflow-wrap:anywhere]"><UiLabel>{row.note}</UiLabel></div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#d4f8ed] px-3 py-1.5 text-[13px] font-semibold text-[#006252] transition-colors group-hover:bg-[#b5f0de] sm:px-4 sm:text-sm">
                    <UiLabel>{row.action}</UiLabel>
                  </span>
                </Link>
              </li>)}
            </ul>
          </section>
          {recent}
        </div>
        <section aria-label={uiText("学习反馈")} className="min-w-0 rounded-2xl border border-border/40 bg-card px-4 py-1.5 text-sm shadow-[0_4px_18px_rgb(24_66_70/0.06)]">
          {feedback.length>0 && <>
            <h2 className="flex shrink-0 items-center gap-2 py-2 font-semibold"><FeatureIcon name="report" className="size-6"/><UiLabel>已公布反馈</UiLabel></h2>
            <div className="grid min-w-0 gap-x-3 border-b border-border/60 sm:grid-cols-2">
              {feedback.map(a=><Link key={a.id} href={'/student/assignments/'+a.id}
                className="flex min-h-11 min-w-0 items-center justify-between gap-1 hover:text-primary">
                <span className="truncate" title={a.title}>{a.title}</span><ChevronRight className="size-4 shrink-0 text-muted-foreground"/>
              </Link>)}
            </div>
          </>}
          <nav className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 text-xs text-primary sm:text-sm" aria-label={uiText("学习工具")}>
            <Link className="flex min-h-11 items-center gap-1" href="/student/overview"><GraduationCap className="size-4"/><UiLabel>我的学情</UiLabel></Link>
            <Link className="flex min-h-11 items-center" href="/student/knowledge-graph?view=path"><UiLabel>学习路径</UiLabel></Link>
            <Link className="flex min-h-11 items-center" href="/student/notifications"><UiLabel>消息中心</UiLabel></Link>
          </nav>
        </section>
      </div>
    </div>;
}
