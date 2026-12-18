'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { PageFrame, SearchField, Toolbar } from '@/components/ui/workspace';
import { AsyncState } from '@/components/ui/async-state';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { RelationshipMap } from '@/features/learning/relationship-map';

interface Point {id:number;name:string;description:string|null}
interface Relation {from:number;to:number;kind:string}

export default function CourseGraph() {
  const uiText=useUiText();
  const {id}=useParams<{id:string}>();
  const [selected,setSelected]=useState<number>();
  const [query,setQuery]=useState('');
  const {data,error,refresh}=useWorkspaceData<{points:Point[];relations:Relation[]}>('/api/teacher/knowledge-points?course_id='+id);
  if(error)return <AsyncState state="error" error={uiText(error)} onRetry={refresh}/>;
  if(!data)return <AsyncState state="loading"/>;
  const rows=data.points.filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const current=rows.find(p=>p.id===selected)??rows[0];
  return <PageFrame className="space-y-0 overflow-hidden rounded-xl border bg-card shadow-xs">
    <Toolbar className="rounded-none border-0 border-b shadow-none">
      <Link className="mr-2 flex items-center gap-2 text-sm font-medium text-primary" href={'/teacher/courses/'+id}><ArrowLeft className="size-4"/><UiLabel>返回课堂</UiLabel></Link>
      <SearchField className="max-md:order-last max-md:w-full" placeholder={uiText("搜索知识点")} value={query} onChange={e=>setQuery(e.target.value)}/>
      {query && <button className="text-sm text-primary" onClick={()=>setQuery('')}><UiLabel>重置</UiLabel></button>}
      <span className="ml-auto text-sm text-muted-foreground"><UiLabel>课程图谱 ·</UiLabel> {rows.length} <UiLabel>个知识点</UiLabel></span>
    </Toolbar>
    {!current?<AsyncState state="empty" emptyTitle="未找到知识点"/>:
      <div className="grid md:grid-cols-[14rem_minmax(0,1fr)]">
        <aside className="max-h-44 overflow-auto border-b bg-card p-2 md:max-h-[72vh] md:border-r md:border-b-0">
          {rows.map((p,i)=><button key={p.id} className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm hover:bg-muted aria-pressed:font-medium aria-pressed:bg-primary/10 aria-pressed:text-primary"
            aria-pressed={current.id===p.id} onClick={()=>setSelected(p.id)}><span className="text-xs tabular-nums opacity-70">{String(i+1).padStart(2,'0')}</span><span className="break-all">{p.name}</span></button>)}
        </aside>
        <RelationshipMap current={current} points={data.points} relations={data.relations}
          choose={value=>{setQuery('');setSelected(value);}}/>
      </div>}
  </PageFrame>;
}
