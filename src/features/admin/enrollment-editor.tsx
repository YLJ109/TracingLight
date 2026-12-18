'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { AsyncState } from '@/components/ui/async-state';
import { SearchField } from '@/components/ui/workspace';
import { useWorkspaceData } from '@/hooks/use-workspace-data';

interface Roster {
  version:number;
  manual:boolean;
  people:{id:number;name:string;account:string;selected:number|null}[];
}

export function EnrollmentEditor({course,close,saved}:{
  course:{id:number;name:string}; close:()=>void; saved:()=>void;
}) {
  const uiText=useUiText();
  const {data,error,refresh,busy,submit}=useWorkspaceData<Roster>('/api/admin/enrollments?course='+course.id);
  const [query,setQuery]=useState('');
  const [draft,setDraft]=useState<{version:number;manual:boolean;ids:number[]}>();
  const state=draft??{version:data?.version??0,manual:data?.manual??false,ids:data?.people.filter(p=>!data.manual||p.selected).map(p=>p.id)??[]};
  const people=data?.people??[];
  const visible=people.filter(p=>(p.account+' '+p.name).toLowerCase().includes(query.trim().toLowerCase()));
  const checked=new Set(state.ids);
  const count=state.manual?state.ids.length:people.length;
  return <Dialog open onOpenChange={open=>{if(!open&&!busy) close();}}>
    <DialogContent className="flex max-h-[85dvh] flex-col">
      <DialogTitle className="pr-8"><UiLabel>选课名单 ·</UiLabel> {course.name}</DialogTitle>
      <DialogDescription><UiLabel>默认全班跟随分班变化。指定名单只允许本班在读学生，调整后影响课程资料和作业权限。已发布考试沿用原名单。</UiLabel></DialogDescription>
      {error ? <AsyncState state="error" error={uiText(error)} onRetry={refresh}/> : !data ? <AsyncState state="loading"/> : <>
        <div className="flex gap-2">
          {[false,true].map((manual,i)=><Button key={i} className="flex-1" variant={state.manual===manual?'secondary':'outline'}
            aria-pressed={state.manual===manual} onClick={()=>setDraft({...state,manual})}><UiLabel>{manual?'指定学生':'全班'}</UiLabel></Button>)}
        </div>
        <SearchField className="w-full" placeholder={uiText("搜索姓名或账号")} value={query} onChange={e=>setQuery(e.target.value)}/>
        <div className="min-h-0 divide-y overflow-y-auto">
          {!visible.length && <p className="p-4 text-center text-muted-foreground"><UiLabel>没有匹配的在读学生</UiLabel></p>}
          {visible.map(p=><label className="flex min-h-11 items-center gap-3 break-all py-2 text-sm" key={p.id}>
            <input className="size-4 shrink-0 accent-primary" type="checkbox" disabled={!state.manual||busy}
              checked={!state.manual||checked.has(p.id)} onChange={event=>setDraft({...state,
                ids:event.target.checked?[...state.ids,p.id]:state.ids.filter(id=>id!==p.id)})}/>
            {p.name}<span className="ml-auto text-muted-foreground">{p.account}</span>
          </label>)}
        </div>
        {data.version!==state.version && <p role="alert" className="text-sm text-destructive"><UiLabel>名单已更新，请关闭后重新打开。</UiLabel></p>}
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-auto text-sm"><UiLabel>已选</UiLabel> {count} / {people.length}</span>
          <Button variant="outline" disabled={busy} onClick={close}><UiLabel>取消</UiLabel></Button>
          <Button disabled={!draft||busy||data.version!==state.version} onClick={()=>{
            if (!confirm(localMessage('确认将选课名单调整为 '+count+' 人？未选中的学生将失去本课程访问权限。'))) return;
            void submit({course:course.id,...state,ids:state.manual?state.ids:[]},'选课名单已更新',saved);
          }}><UiLabel>保存名单</UiLabel></Button>
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
