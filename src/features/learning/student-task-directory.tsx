'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useRef, useState, type ReactNode } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AsyncState } from '@/components/ui/async-state';
import { ChoiceField, PageFrame, Pager, SearchField, Toolbar } from '@/components/ui/workspace';
import { cn } from '@/lib/utils';
import { taskAction, taskCount, taskSurface, taskToolbar } from './student-task-styles';

export interface StudentTask {
  id:number;
  courseId:number;
  course:string;
  title:string;
  detail:string;
  badge?:string;
  state:string;
  tone:string;
  schedule:string;
  extra?:ReactNode;
  href:string;
  action:string;
  active:boolean;
}

type DirectoryProps = {
  kind:'作业'|'考试';
  placeholder:string;
  tasks:StudentTask[];
  statuses:Record<string,string>;
  pageSize:number;
  error:string;
  loading:boolean;
  refresh:()=>Promise<void>;
  secondary?:ReactNode;
};

function TaskRow({item,label,kind}:{item:StudentTask;label:string;kind:DirectoryProps['kind']}) {
  const icon = item.state==='returned' ? 'errors' : kind==='作业' ? 'work' : 'exam';
  return <li className={cn(taskSurface,
    'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 p-3 text-sm [overflow-wrap:anywhere]',
    'sm:px-4 md:grid-cols-[minmax(0,1fr)_11rem_6rem_6rem] md:gap-x-3 md:py-2.5 lg:px-5')}>
    <div className="flex min-w-0 items-center gap-2 sm:gap-3">
      <FeatureIcon name={icon} className="size-10 shrink-0 sm:size-11"/>
      <div className="min-w-0">
        <h3 className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold leading-5 sm:text-base">
          {item.title}
          {item.badge && <span className="inline-flex shrink-0 items-center rounded bg-violet-100 px-1.5 py-0.5 text-[11px] font-medium text-violet-700"><UiLabel>{item.badge}</UiLabel></span>}
        </h3>
        <p className="mt-1 text-xs leading-4 text-muted-foreground sm:text-[13px]">{item.course}{item.detail && <> · <UiLabel>{item.detail}</UiLabel></>}</p>
      </div>
    </div>
    <div className="min-w-0 text-xs leading-5 tabular-nums text-muted-foreground max-md:col-start-1 max-md:row-start-2 min-[380px]:max-sm:pl-12 sm:max-md:pl-14 md:text-[13px]">
      <UiLabel>{item.schedule}</UiLabel>
      {item.extra && <div className={cn('text-xs',item.active && 'font-medium text-primary')}><UiLabel>{item.extra}</UiLabel></div>}
    </div>
    <span className={cn('w-fit rounded-full px-2 py-0.5 text-xs font-medium max-md:col-start-2 max-md:row-start-2 max-md:justify-self-center',item.tone)}>
      <UiLabel>{label}</UiLabel>
    </span>
    <Button asChild variant="secondary" className={cn(taskAction,
      'w-20 justify-self-end px-2 max-md:col-start-2 max-md:row-start-1 sm:w-24',
      !item.active && 'bg-[#e3f8f2]')}>
      <Link href={item.href}><UiLabel>{item.action}</UiLabel></Link>
    </Button>
  </li>;
}

export function StudentTaskDirectory(props:DirectoryProps) {
  return <Suspense fallback={<AsyncState state="loading"/>}><TaskList {...props}/></Suspense>;
}

function TaskList({kind,placeholder,tasks,statuses,pageSize,error,loading,refresh,secondary}:DirectoryProps) {
  const uiText=useUiText();
  const params=useSearchParams();
  const anchor=useRef<HTMLUListElement>(null);
  const [query,setQuery]=useState(()=>params.get('q') ?? '');
  const [refreshing,setRefreshing]=useState(false);
  const course=params.get('course_id') || 'all';
  const value=params.get('status') || '';
  const status=Object.hasOwn(statuses,value)?value:'all';
  const page=Number(params.get('page'));
  const courses=new Map(tasks.map(t=>[String(t.courseId),t.course]));
  const search=query.toLowerCase().trim();
  const matches=tasks.filter(t=>(course==='all'||course===String(t.courseId))
    && (t.title+' '+t.course).toLowerCase().includes(search));
  const rows=matches.filter(t=>status==='all'||status===t.state);
  const current=Math.min(Number.isSafeInteger(page)&&page>0?page:1,Math.ceil(rows.length/pageSize)||1);

  // 只替换当前历史项，返回列表时恢复课程、检索条件和页码。
  function update(changes:Record<string,string>) {
    const url=new URL(window.location.href);
    url.searchParams.delete('page');
    for (const [key,next] of Object.entries(changes)) {
      if (!next || (key!=='q' && next==='all')) url.searchParams.delete(key);
      else url.searchParams.set(key,next);
    }
    window.history.replaceState(null,'',url);
  }
  function reset() {
    setQuery('');
    update({q:'',course_id:'',status:''});
  }
  async function reload() {
    setRefreshing(true);
    try { await refresh(); } finally { setRefreshing(false); }
  }
  const field='min-w-0 w-full max-md:min-h-11 max-md:px-2 md:w-36 [&_[data-slot=select-value]]:truncate';
  return <PageFrame className="space-y-3 md:space-y-4">
    <Toolbar className={taskToolbar}>
      <div className="flex w-full items-center gap-1 md:contents">
        <SearchField className="w-auto flex-1 max-md:[&_input]:h-11 md:min-w-44 md:max-w-72" placeholder={uiText(placeholder)}
          value={query} onChange={e=>{setQuery(e.target.value);update({q:e.target.value});}}/>
        <Button title={uiText("重置")} aria-label={uiText("重置")} variant="ghost" className="gap-1 px-2 max-md:size-11 md:order-2" onClick={reset}>
          <RotateCcw/><span className="max-md:sr-only"><UiLabel>重置</UiLabel></span>
        </Button>
        <Button title={uiText("刷新")} aria-label={uiText("刷新")} variant="ghost" size="icon" className="max-md:size-11 md:order-3" disabled={refreshing} onClick={reload}>
          <RefreshCw className={refreshing?'animate-spin':''}/>
        </Button>
      </div>
      <div className="flex w-full min-w-0 items-center gap-2 md:contents">
        {(courses.size>1 || course!=='all') && <ChoiceField label={uiText("课程")} className={field} value={course}
          options={[{value:'all',label:'全部课程'},...Array.from(courses,([value,label])=>({value,label})),
            ...(course!=='all'&&!courses.has(course)?[{value:course,label:'指定课程'}]:[])]}
          onChange={v=>update({course_id:v})}/>}
        <ChoiceField label={uiText("状态")} className={field} value={status} onChange={v=>update({status:v})}
          options={[{value:'all',label:'全部状态'},...Object.entries(statuses).map(([value,label])=>({
            value,label:uiText(label)+' ('+matches.filter(t=>t.state===value).length+')',
          }))]}/>
        {secondary && <div className="ml-auto shrink-0 md:order-4">{secondary}</div>}
      </div>
    </Toolbar>
    {error ? <AsyncState state="error" error={uiText(error)} onRetry={refresh}/> :
      loading ? <AsyncState state="loading"/> :
      !rows.length ? <AsyncState state="empty" emptyTitle={tasks.length?'没有匹配的'+kind:'暂无'+kind}/> :
      <>
        <div className="flex items-center gap-2 px-1">
          <h2 className="text-lg font-semibold leading-7 sm:text-xl">
            <UiLabel>{status==='all'?(search?'搜索结果':'全部'+kind):statuses[status]}</UiLabel>
          </h2>
          <span className={taskCount}>{rows.length}</span>
        </div>
        <ul ref={anchor} className="grid scroll-mt-20 gap-2.5 md:gap-2" aria-label={uiText(kind+'列表')}>
          {rows.slice((current-1)*pageSize,current*pageSize).map(item=>
            <TaskRow key={item.id} kind={kind} item={item} label={statuses[item.state]}/>)}
        </ul>
        <div className="px-1 py-1"><Pager page={current} size={pageSize} total={rows.length}
          onChange={next=>{
            update({page:String(next)});
            anchor.current?.scrollIntoView({block:'start'});
          }}/></div>
      </>}
  </PageFrame>;
}
