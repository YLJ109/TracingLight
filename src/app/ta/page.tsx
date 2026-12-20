'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { Button } from '@/components/ui/button';
import { AsyncState } from '@/components/ui/async-state';
import { ChoiceField, PageFrame, Pager, SearchField, Toolbar } from '@/components/ui/workspace';
import { formatDateTime } from '@/lib/date';

interface Progress {
  courses:{id:number;name:string;semester:string|null}[];
  selected?:number;
  items:{id:number;title:string;end:string;total:number;missing:string[]}[];
}

export default function AssistantPage() {
  const uiText=useUiText();
  const [course,setCourse]=useState('');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const {data,error,refresh}=useWorkspaceData<Progress>('/api/ta'+(course?'?course='+course:''),60000);
  if (error) return <AsyncState state="error" error={uiText(error)} onRetry={()=>{if(course) setCourse(''); else void refresh();}}/>;
  if (!data) return <AsyncState state="loading"/>;
  if (!data.courses.length) return <PageFrame>
    <AsyncState state="empty" emptyTitle="暂无协助课程" emptyDescription="请联系管理员分配课程。"/>
    <Button variant="outline" onClick={refresh}><UiLabel>刷新课程</UiLabel></Button>
  </PageFrame>;
  const items=data.items.filter(t=>t.title.toLowerCase().includes(query.trim().toLowerCase()));
  const current=Math.min(page,Math.ceil(items.length/12)||1);
  return <PageFrame>
    <Toolbar className="max-md:[&_button]:min-h-11 max-md:[&_input]:h-11">
      <ChoiceField className="w-full min-w-0 md:w-72" label={uiText("协助课程")} value={String(data.selected??'')}
        options={data.courses.map(c=>({label:[c.name,c.semester].filter(Boolean).join(' · '),value:String(c.id)}))}
        onChange={value=>{setCourse(value);setPage(1);setQuery('');}}/>
      <SearchField className="flex-1 md:max-w-72" placeholder={uiText("搜索作业")} value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/>
      <Button variant="outline" onClick={refresh}><UiLabel>刷新</UiLabel></Button>
    </Toolbar>
    <section className="divide-y rounded-xl border bg-card">
      <h1 className="px-4 py-3 font-semibold"><UiLabel>作业提交进度</UiLabel></h1>
      {!items.length && <AsyncState state="empty" minHeight="min-h-44" emptyTitle={query?'没有匹配的作业':'暂无已发布的作业'}/>}
      {items.slice((current-1)*12,current*12).map(t=><details key={t.id} className="px-4 py-2 text-sm">
        <summary className="cursor-pointer py-2">
          <span className="font-medium">{t.title}</span>
          <span className="mt-1 flex flex-wrap justify-between gap-2 text-muted-foreground">
            <span><UiLabel>截止</UiLabel> {formatDateTime(t.end)}</span>
            <span className="tabular-nums"><UiLabel>已交</UiLabel> {t.total-t.missing.length} / {t.total} <UiLabel>· 未交</UiLabel> {t.missing.length}</span>
          </span>
        </summary>
        <p className="rounded-lg bg-muted p-3 leading-7"><UiLabel>{t.missing.length?'未交名单　'+t.missing.join('、'):t.total?'全部已交':'暂无在读学生'}</UiLabel></p>
      </details>)}
      {items.length>12 && <div className="p-3"><Pager total={items.length} page={current} size={12} onChange={setPage}/></div>}
    </section>
  </PageFrame>;
}
