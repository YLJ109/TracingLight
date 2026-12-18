'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { CourseCover } from '@/features/courses/course-cover';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { AsyncState } from '@/components/ui/async-state';
import { Button } from '@/components/ui/button';
import { PageFrame, Pager, ChoiceField, SearchField } from '@/components/ui/workspace';
import type { teacherDirectory } from '@/app/api/teacher/courses/directory';

type Courses=ReturnType<typeof teacherDirectory>;
const size=20;

export function TeacherCourses() {
  const uiText=useUiText();
  const {data,error,refresh}=useWorkspaceData<{data:Courses}>('/api/teacher/courses?view=directory');
  const params=useSearchParams();
  const q=params.get('q')??'';
  const term=params.get('term')??'all';
  const pending=params.get('pending')==='1';
  const restored=useRef(false);
  useEffect(()=>{
    if(!data||restored.current) return;
    restored.current=true;
    const anchor=location.hash.slice(1);
    if(/^course-\d+$/.test(anchor)) {
      const card=document.getElementById(anchor);
      card?.focus({preventScroll:true});
      card?.scrollIntoView({block:'nearest'});
    }
  },[data]);
  if(error) return <AsyncState state="error" error={uiText(error)} onRetry={refresh}/>;
  if(!data) return <AsyncState state="loading"/>;
  const courses=data.data;
  const terms=[...new Set(courses.map(c=>c.semester||''))].sort().reverse();
  const visible=courses.filter(c=>(!pending||c.pending>0) && (term==='all'||term==='t_'+(c.semester??'')) &&
    [c.name,c.className,c.semester,c.description].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  const page=Math.min(Math.max(1,Number.parseInt(params.get('page')??'',10)||1),Math.ceil(visible.length/size)||1);
  function filter(key?:string,value?:string) {
    const next=new URLSearchParams(key?location.search:'');
    next.delete('page');
    if(key) {
      if(value) next.set(key,value); else next.delete(key);
    }
    history.replaceState(null,'',location.pathname+(next.size?'?'+next:''));
  }
  const suffix=params.size?'?'+params:'';
  const count=courses.filter(c=>c.pending>0).length;
  return <PageFrame className="space-y-4 md:space-y-5">
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex min-h-11 items-center gap-1 rounded-full border border-primary/10 bg-card/90 p-1 text-sm sm:mr-auto">
        <button type="button" aria-pressed={!pending} onClick={()=>filter('pending')}
          className="flex h-11 items-center gap-1.5 rounded-full px-3 font-medium text-muted-foreground aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-accent-foreground sm:h-9 sm:px-4">
          <UiLabel>我教的课</UiLabel> <span className="tabular-nums">{courses.length}</span>
        </button>
        <button type="button" aria-pressed={pending} onClick={()=>filter('pending','1')}
          className="flex h-11 items-center gap-1.5 rounded-full px-3 font-medium text-muted-foreground aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-accent-foreground sm:h-9 sm:px-4">
          <UiLabel>有待批</UiLabel> <span className="tabular-nums">{count}</span>
        </button>
      </div>
      <Button className="ml-auto rounded-full max-sm:size-11 sm:order-last sm:ml-0" size="icon" variant="outline" aria-label={uiText("刷新课程")} onClick={refresh}><RefreshCw/></Button>
      <SearchField className="min-w-36 max-sm:flex-1 max-sm:[&_input]:h-11 [&_input]:rounded-full [&_input]:border-primary/10" placeholder={uiText("搜索课程、班级或学期")} value={q}
        onChange={e=>filter('q',e.target.value)}/>
      {(terms.length>1||term!=='all') && <ChoiceField label={uiText("按学期筛选")} className="rounded-full max-sm:h-11 max-sm:w-32" value={term}
        onChange={v=>filter('term',v==='all'?'':v)}
        options={[{value:'all',label:'全部学期'},...terms.map(t=>({value:'t_'+t,label:t||'未设置学期'}))]}/>}
      {(q||pending||term!=='all')&&<Button variant="ghost" className="max-sm:h-11" onClick={()=>filter()}><UiLabel>重置</UiLabel></Button>}
    </div>
    {!visible.length?<AsyncState state="empty" emptyTitle={!courses.length?'暂无授课课程':pending&&!q&&term==='all'?'暂无待批作业':'没有匹配的课程'}/>:
      <ul aria-label={uiText("我教的课")} className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 md:gap-5 lg:grid-cols-3 xl:grid-cols-4 min-[1650px]:grid-cols-5">
        {visible.slice((page-1)*size,page*size).map(c=><li key={c.id} className="min-w-0">
          <Link id={'course-'+c.id} href={'/teacher/courses/'+c.id+suffix}
            onClick={event=>{
              if(!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey) history.replaceState(null,'',location.pathname+location.search+'#course-'+c.id);
            }}
            className="group flex h-full min-w-0 overflow-hidden rounded-[18px] border border-primary/10 bg-card shadow-[0_5px_18px_rgba(20,97,88,0.065)] transition-[box-shadow,border-color] hover:border-primary/30 hover:shadow-[0_9px_25px_rgba(20,97,88,0.12)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary min-[360px]:flex-col">
            <CourseCover id={c.id} name={c.name} className="max-[360px]:aspect-auto max-[360px]:w-24 max-[360px]:shrink-0"/>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3 md:p-4">
              <h2 className="line-clamp-2 break-all font-bold leading-snug transition-colors group-hover:text-primary md:text-lg" title={c.name}>{c.name}</h2>
              <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground md:text-sm">
                <span className="truncate" title={c.className??undefined}><UiLabel>{c.className||'未分班'}</UiLabel></span>
                <span className="shrink-0 tabular-nums">· {c.students} <UiLabel>人</UiLabel></span>
              </p>
              <div className="mt-auto flex items-center justify-between gap-1 pt-1.5 text-xs tabular-nums text-muted-foreground md:text-[13px]">
                {c.pending>0?<span className="rounded-full bg-accent px-2.5 py-1 font-semibold text-accent-foreground">{c.pending} <UiLabel>份待批改</UiLabel></span>:
                  <span className="flex min-w-0 items-center gap-1.5">
                    <FeatureIcon name={c.semester?'calendar':'classroom'} className="size-6 md:size-7"/>
                    <span className="truncate" title={c.semester??undefined}><UiLabel>{c.semester||'课堂签到'}</UiLabel></span>
                  </span>}
                <ArrowUpRight className="size-4 shrink-0 text-primary"/>
              </div>
            </div>
          </Link>
        </li>)}
      </ul>}
    {visible.length>size && <Pager page={page} size={size} total={visible.length} onChange={n=>filter('page',n===1?'':String(n))}/>}
  </PageFrame>;
}
