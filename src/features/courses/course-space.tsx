'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronDown, Network, Presentation } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageFrame, SearchField } from '@/components/ui/workspace';
import { CourseCover } from './course-cover';
import { CourseTimetable } from './course-timetable';
import { ResourceList, MaterialRows } from './resource-list';
import type { StudentCourse, CourseDetail, Material } from './types';

const tabs = [['learn','学习'],['work','作业'],['lab','实验报告'],['exams','考试'],['materials','资料'],['graph','图谱']];
const panel='surface-card min-w-0 px-4 md:px-5';
const heading='flex items-center gap-2.5 border-b py-4 text-base font-semibold';

function Directory({files}:{files:Material[]}) {
  const chapters=new Map<string,Material[]>();
  for (const file of files) {
    const name=file.chapter?.trim()||'课程材料';
    if (!chapters.has(name)) chapters.set(name,[]);
    chapters.get(name)!.push(file);
  }
  const resume=files.filter(m=>!m.done&&m.last).sort((a,b)=>b.last!.localeCompare(a.last!))[0]??files.find(m=>!m.done);
  return <section className={panel}>
    <h2 className={heading}><FeatureIcon name="book"/><UiLabel>课程目录</UiLabel></h2>
    {files.length===0 && <p className="py-10 text-center text-sm text-muted-foreground"><UiLabel>老师尚未发布学习材料</UiLabel></p>}
    {[...chapters].map(([title,items],index)=>
      <details key={title} className="group/chapter border-b last:border-0" open={resume?items.includes(resume):index===0}>
        <summary className="flex cursor-pointer list-none items-center gap-2 py-4 text-sm font-semibold">
          <ChevronDown className="size-4 shrink-0 -rotate-90 transition-transform group-open/chapter:rotate-0"/>
          <span className="min-w-0 flex-1 break-words"><UiLabel>{title}</UiLabel></span>
          <span className="text-xs font-normal tabular-nums text-muted-foreground">{items.filter(m=>m.done).length} / {items.length}</span>
        </summary>
        <div className="border-t md:ml-5"><MaterialRows files={items} resume={resume?.id}/></div>
      </details>
    )}
  </section>;
}

export function CourseSpace({course,detail,back}:{course:StudentCourse;detail:CourseDetail;back:string}) {
  const uiText=useUiText();
  const params=useSearchParams();
  const [query,setQuery]=useState('');
  const initialTab=detail.materials.length?'learn':detail.assignments.length?'work':detail.papers.length?'exams':'learn';
  const active=tabs.find(([key])=>params.get('tab')===key)?.[0]??initialTab;
  const graph='/student/knowledge-graph?course_id='+course.id;
  const match=(text:string)=>text.toLowerCase().includes(query.trim().toLowerCase());
  const searching=query.trim().length>0;
  const materials=detail.materials.filter(m=>match(m.title));
  const assignments=detail.assignments.filter(({a})=>match(a.title));
  const ordinary=assignments.filter(({a})=>!a.is_lab_report);
  const reports=assignments.filter(({a})=>a.is_lab_report);
  const papers=detail.papers.filter(e=>match(e.title));
  const due=assignments.filter(w=>w.state==='pending'||w.state==='returned');
  const exams=papers.filter(e=>e.state==='open'||e.state==='in_progress'||e.state==='upcoming')
    .sort((a,b)=>Number(a.state==='upcoming')-Number(b.state==='upcoming'));
  function change(key:string) {
    setQuery('');
    const next=new URLSearchParams(params);
    next.set('tab',key);
    window.history.replaceState(null,'','/student/courses?'+next);
  }
  const pathway=<div className="space-y-2 py-4">
    <Link className="flex min-h-11 items-center gap-2 text-sm font-medium text-primary" href={graph+'&view=path'}><UiLabel>查看学习路径</UiLabel><ArrowUpRight size={16}/></Link>
    <Link className="flex min-h-11 items-center gap-2 text-sm text-primary" href={graph}><Network size={16}/><UiLabel>知识图谱</UiLabel></Link>
  </div>;
  const results=<div className="space-y-4">
    {searching && <div className="flex items-center justify-between gap-3 text-sm" role="status"><UiLabel>匹配</UiLabel> {materials.length+assignments.length+papers.length} <UiLabel>项资源</UiLabel>
      <Button variant="ghost" onClick={()=>setQuery('')}><UiLabel>清空搜索</UiLabel></Button></div>}
    {((searching&&materials.length>0)||(!searching&&active==='materials')) && <section className={panel}><h2 className={heading}><FeatureIcon name="folder"/><UiLabel>课程材料</UiLabel></h2>
      {materials.length?<MaterialRows files={materials}/>:<p className="py-8 text-muted-foreground"><UiLabel>暂无材料</UiLabel></p>}</section>}
    {((searching&&ordinary.length>0)||(!searching&&active==='work')) && <section className={panel}><h2 className={heading}><FeatureIcon name="work"/><UiLabel>课程作业</UiLabel></h2>
      {ordinary.length?<ResourceList assignments={ordinary}/>:<p className="py-8 text-muted-foreground"><UiLabel>暂无作业</UiLabel></p>}</section>}
    {((searching&&reports.length>0)||(!searching&&active==='lab')) && <section className={panel}><h2 className={heading}><FeatureIcon name="document"/><UiLabel>实验报告</UiLabel></h2>
      {reports.length?<ResourceList assignments={reports}/>:<p className="py-8 text-muted-foreground"><UiLabel>老师尚未发布实验报告</UiLabel></p>}</section>}
    {((searching&&papers.length>0)||(!searching&&active==='exams')) && <section className={panel}><h2 className={heading}><FeatureIcon name="exam"/><UiLabel>课程考试</UiLabel></h2>
      {papers.length?<ResourceList papers={papers}/>:<p className="py-8 text-muted-foreground"><UiLabel>暂无考试安排</UiLabel></p>}</section>}
  </div>;
  return <PageFrame className="space-y-4 md:space-y-5">
    <Link replace href={back+'#course-'+course.id} className="inline-flex min-h-9 items-center gap-2 text-sm font-medium text-primary"><ArrowLeft size={16}/><UiLabel>返回我的课程</UiLabel></Link>
    <div className="flex flex-wrap items-center gap-3 md:gap-5">
      <CourseCover {...course} className="w-24 shrink-0 rounded-lg md:w-40"/>
      <div className="min-w-0 flex-1"><h1 className="break-words text-lg font-semibold md:text-xl">{course.name}</h1>
        <p className="mt-1 break-words text-xs text-muted-foreground md:text-sm">{[course.teacher,course.className,course.semester].filter(Boolean).join(' · ')}</p>
        {course.total>0&&<p className="mt-1 text-xs text-muted-foreground"><UiLabel>已学材料</UiLabel> {course.completed} / {course.total}</p>}
      </div>
      <Button asChild variant="outline" className="max-sm:w-full max-md:min-h-11"><Link href={'/student/attendance?course_id='+course.id}><Presentation/><UiLabel>课堂活动</UiLabel></Link></Button>
      <CourseTimetable courseId={course.id}/>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b max-lg:flex-col-reverse max-lg:items-stretch">
      <div className="flex gap-2 overflow-x-auto whitespace-nowrap sm:gap-6" aria-label={uiText("课内栏目")}>
        {tabs.map(([key,label])=><button key={key} aria-pressed={!searching&&active===key} onClick={()=>change(key)}
          className="min-h-11 border-b-[3px] border-transparent px-1 text-sm font-medium text-muted-foreground hover:text-primary aria-pressed:border-primary aria-pressed:font-semibold aria-pressed:text-primary"><UiLabel>{label}</UiLabel></button>)}
      </div>
      <SearchField className="w-full lg:mb-2 lg:w-64 max-md:[&_input]:h-11" placeholder={uiText("搜索本课材料或作业")} value={query} onChange={e=>setQuery(e.target.value)}/>
    </div>
    {!searching&&active==='learn'?<div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
      <Directory files={materials}/>
      <div className={panel}>
        {(due.length>0||exams.length>0)&&<section>
          <h2 className={heading}><FeatureIcon name="calendar"/><UiLabel>本课提醒</UiLabel></h2>
          <ResourceList assignments={due.slice(0,2)} papers={exams.slice(0,1)}/>
          {due.length>2&&<Button variant="link" className="px-0" onClick={()=>change('work')}><UiLabel>查看全部</UiLabel> {due.length} <UiLabel>项待交作业</UiLabel></Button>}
        </section>}
        <section><h2 className={heading}><FeatureIcon name="light"/><UiLabel>知识与复习</UiLabel></h2>{pathway}</section>
      </div>
    </div>:!searching&&active==='graph'?<section className={panel}><h2 className={heading}>{course.name} <UiLabel>· 知识与复习</UiLabel></h2>{pathway}</section>:results}
  </PageFrame>;
}
