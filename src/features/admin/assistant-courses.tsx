'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/workspace';

export function AssistantCourses({name,courses,assigned,busy,save,close}:{
  name:string; courses:{id:number;name:string;semester:string|null}[];
  assigned:number[]; busy:boolean; save:(ids:number[])=>void; close:()=>void;
}) {
  const uiText=useUiText();
  const [selected,setSelected]=useState(assigned);
  const [query,setQuery]=useState('');
  const options=courses.filter(c=>[c.name,c.id,c.semester].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <Dialog open onOpenChange={open=>{if(!open&&!busy) close();}}>
    <DialogContent className="flex max-h-[85dvh] flex-col">
      <DialogTitle className="pr-8"><UiLabel>课程授权 ·</UiLabel> {name}</DialogTitle>
      <DialogDescription><UiLabel>助教可以查看所选课程的作业提交进度和未交名单，无法查看答卷或修改成绩。</UiLabel></DialogDescription>
      <SearchField className="w-full" value={query} onChange={e=>setQuery(e.target.value)} placeholder={uiText("搜索课程、编号或学期")}/>
      <div className="min-h-0 divide-y overflow-y-auto">
        {!options.length && <p className="p-4 text-center text-sm text-muted-foreground"><UiLabel>没有匹配的课程</UiLabel></p>}
        {options.map(c=><label key={c.id} className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-sm">
          <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={selected.includes(c.id)}
            onChange={e=>setSelected(e.target.checked?[...selected,c.id]:selected.filter(id=>id!==c.id))}/>
          <span className="min-w-0 flex-1 break-words">{c.name} · {c.id}</span>
          <span className="text-xs text-muted-foreground">{c.semester}</span>
        </label>)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-sm text-muted-foreground"><UiLabel>已选</UiLabel> {selected.length} <UiLabel>门</UiLabel></span>
        <Button variant="outline" onClick={close} disabled={busy}><UiLabel>取消</UiLabel></Button>
        <Button disabled={busy} onClick={()=>save(selected)}><UiLabel>保存授权</UiLabel></Button>
      </div>
    </DialogContent>
  </Dialog>;
}
