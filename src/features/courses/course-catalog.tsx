'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { PageFrame, SearchField, ChoiceField, Pager } from '@/components/ui/workspace';
import { Button } from '@/components/ui/button';
import { CourseCover } from './course-cover';
import { CourseTimetable } from './course-timetable';
import type { StudentCourse } from './types';

const size=20;
const normalize=(text:string)=>text.toLowerCase().replace(/\s/g,'');

export function CourseCatalog({courses}:{courses:StudentCourse[]}) {
  const uiText=useUiText();
  const params=useSearchParams();
  useEffect(()=>{
    const anchor=location.hash.slice(1);
    if (!/^course-\d+$/.test(anchor)) return;
    const card=document.getElementById(anchor);
    card?.focus({preventScroll:true});
    card?.scrollIntoView({block:'nearest'});
  },[]);
  const query=params.get('q')??'';
  const pending=params.get('pending')==='1';
  const semester=params.get('semester')??'';
  const terms=[...new Set(courses.map(c=>c.semester||'未设置学期'))].sort().reverse();
  const list=courses.filter(c=>(!semester||semester===(c.semester||'未设置学期')) &&
    normalize([c.name,c.teacher,c.className].join(' ')).includes(normalize(query)));
  const due=list.filter(c=>c.pending>0);
  const results=pending?due:list;
  const page=Math.min(Math.max(parseInt(params.get('p')??'1',10)||1,1),Math.ceil(results.length/size)||1);
  function update(key:string,value:string) {
    const next=new URLSearchParams(params);
    next.delete('p');
    if(value) next.set(key,value); else next.delete(key);
    window.history.replaceState(null,'','/student/courses'+(next.size?'?'+next:''));
  }
  return <PageFrame className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
      <div className="flex items-center gap-6 text-sm">
        {['我学的课','有待办'].map((label,i)=>{
          const active=pending===Boolean(i);
          return <button key={label} type="button" aria-pressed={active} onClick={()=>update('pending',i?'1':'')}
            className="min-h-11 border-b-[3px] border-transparent font-medium text-muted-foreground hover:text-primary aria-pressed:border-primary aria-pressed:font-semibold aria-pressed:text-primary">
            <UiLabel>{label}</UiLabel><span className="ml-2 tabular-nums">{i?due.length:list.length}</span>
          </button>;
        })}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
        <CourseTimetable courses={courses}/>
        {terms.length>1||semester ? <ChoiceField label={uiText("按学期筛选")} className="max-sm:w-full" value={semester||'all'} onChange={v=>update('semester',v==='all'?'':v)}
          options={[{value:'all',label:'全部学期'},...terms.map(t=>({label:t,value:t}))]}/> :
          terms[0]!=='未设置学期' && <span className="mr-2 text-sm text-muted-foreground max-sm:hidden">{terms[0]} <UiLabel>学期</UiLabel></span>}
        <SearchField className="w-full sm:w-60 max-md:[&_input]:h-11" placeholder={uiText("搜索课程、教师或班级")} value={query}
          onChange={e=>update('q',e.target.value)} maxLength={80}/>
      </div>
    </div>
    {results.length===0?<div className="space-y-3 py-14 text-center">
      <p className="text-muted-foreground"><UiLabel>{pending&&list.length?'当前课程没有待办':'没有匹配的课程'}</UiLabel></p>
      <Button variant="outline" asChild><Link href="/student/courses" replace><UiLabel>查看全部课程</UiLabel></Link></Button>
    </div>:<ul aria-label={uiText("我学的课")} className="grid grid-cols-1 gap-x-3 gap-y-4 min-[360px]:grid-cols-2 sm:gap-5 min-[1000px]:grid-cols-3 min-[1260px]:grid-cols-4 min-[1650px]:grid-cols-5">
      {results.slice((page-1)*size,page*size).map(c=>{
        const next=new URLSearchParams(params);
        next.set('course_id',String(c.id));
        const duplicate=courses.some(other=>other.id!==c.id&&other.name===c.name);
        const subtitle=[c.teacher,duplicate&&c.className,(duplicate||terms.length>1)&&c.semester].filter(Boolean).join(' · ');
        return <li key={c.id} className="min-w-0">
          <Link id={'course-'+c.id} href={'/student/courses?'+next}
            onClick={event=>{
              if(!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey)
                history.replaceState(null,'',location.pathname+location.search+'#course-'+c.id);
            }} className="group flex h-full flex-col overflow-hidden scroll-mt-4 rounded-[18px] border bg-card shadow-[0_5px_20px_rgb(24_81_80/7%)] transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring max-[360px]:flex-row max-[360px]:items-center max-[360px]:pl-3">
            <CourseCover {...c} className="max-sm:aspect-[1.72/1] max-[360px]:w-24 max-[360px]:shrink-0 max-[360px]:rounded-lg"/>
            <div className="flex min-w-0 flex-1 flex-col p-3 sm:p-4">
              <h2 title={c.name} className="line-clamp-2 break-words text-[15px] font-semibold group-hover:text-primary sm:text-base">{c.name}</h2>
              <p title={subtitle} className="mb-3 mt-1 line-clamp-2 break-words text-xs text-muted-foreground sm:mb-5 sm:text-[13px]"><UiLabel>{subtitle||'暂未分配教师'}</UiLabel></p>
              <div className="mt-auto text-xs sm:text-[13px]">
                {c.total>0?<><div className="flex justify-between gap-1"><span className="text-muted-foreground"><UiLabel>已学材料</UiLabel></span><b className="tabular-nums">{c.completed} / {c.total}</b></div>
                  <div aria-hidden className="mt-2 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:c.completed/c.total*100+'%'}}/></div></>:<p className="min-h-[30px] text-muted-foreground"><UiLabel>暂无材料</UiLabel></p>}
                <div className="mt-3 flex items-center justify-between border-t pt-3 text-muted-foreground max-[360px]:mt-1 max-[360px]:border-0 max-[360px]:pt-0">
                  {c.pending>0?<strong className="font-semibold text-warning">{c.pending} <UiLabel>项待办</UiLabel></strong>:uiText(!c.total?'进入课程':c.completed===c.total?'复习课程':c.started?'继续学习':'开始学习')}
                  <ChevronRight className="size-4 group-hover:text-primary"/>
                </div>
              </div>
            </div>
          </Link>
        </li>;
      })}
    </ul>}
    {results.length>size&&<Pager page={page} total={results.length} size={size} onChange={p=>update('p',String(p))}/>}
  </PageFrame>;
}
