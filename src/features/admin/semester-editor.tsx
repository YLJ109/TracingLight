'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ChoiceField } from '@/components/ui/workspace';
import { apiFetch } from '@/lib/api-fetch';
import type { Semester } from '@/services/semesters';

type Draft={row?:Semester;previous:number|null;year:string;term:string;current:boolean};

export function SemesterEditor({rows,close,refresh}:{
  rows:Semester[];close:()=>void;refresh:()=>Promise<void>;
}) {
  const uiText=useUiText();
  const [draft,setDraft]=useState<Draft>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const submitting=useRef(false);
  const current=rows.find(row=>row.current);
  function edit(row?:Semester) {
    const now=new Date();
    setError('');
    setDraft({row,previous:current?.id??null,current:row?.current??!rows.length,
      year:String(row?.year??current?.year??(now.getFullYear()-(now.getMonth()<8?1:0))),term:String(row?.term??1)});
  }
  async function save(body:object) {
    if(submitting.current) return;
    submitting.current=true;
    setBusy(true);
    setError('');
    try {
      const res=await apiFetch('/api/admin/semesters',{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
      const result=await res.json();
      if(!res.ok) {
        setError(result.error||'保存失败，请刷新后重试');
        return;
      }
      await refresh();
      setDraft(undefined);
      toast.success(localMessage('学期已保存'));
    } catch {
      setError('保存结果未确认，请刷新后核对');
    } finally {
      submitting.current=false;
      setBusy(false);
    }
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!busy) close();}}>
    <DialogContent className="flex flex-col gap-4 p-4 sm:max-w-xl sm:p-6">
      <DialogTitle className="pr-8"><UiLabel>{!draft?'学期管理':draft.row?'编辑学期':'新增学期'}</UiLabel></DialogTitle>
      <DialogDescription><UiLabel>当前学期用于预填新课程。调整学期不会更改已有课程的学期或开放时间。</UiLabel></DialogDescription>
      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
        <UiLabel>{error}</UiLabel><Button size="sm" variant="outline" disabled={busy} onClick={()=>{
          setError('');setDraft(undefined);void refresh();
        }}><UiLabel>刷新列表</UiLabel></Button>
      </div>}
      {draft?<form className="space-y-4" onSubmit={event=>{
        event.preventDefault();
        const values=new FormData(event.currentTarget);
        void save({...(draft.row?{action:'edit',id:draft.row.id,version:draft.row.version}:{action:'create'}),
          year:Number(draft.year),term:Number(draft.term),current:draft.current,previous:draft.previous,
          start:values.get('start'),end:values.get('end')});
      }}>
        <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
          <label className="grid gap-1"><UiLabel>学年起始年份</UiLabel>
            <Input type="number" required min={1000} max={9998} value={draft.year}
              onChange={e=>setDraft({...draft,year:e.target.value})}/>
          </label>
          <div className="grid gap-1"><span><UiLabel>学期</UiLabel></span>
            <ChoiceField label={uiText("学期序号")} className="w-full" value={draft.term} disabled={busy}
              onChange={term=>setDraft({...draft,term})} options={['第一学期','第二学期','第三学期','第四学期']
                .map((label,i)=>({label,value:String(i+1)}))}/>
          </div>
          <label className="grid min-w-0 gap-1"><UiLabel>开始日期</UiLabel><Input type="date" required name="start" defaultValue={draft.row?.start}/></label>
          <label className="grid min-w-0 gap-1"><UiLabel>结束日期</UiLabel><Input type="date" required name="end" defaultValue={draft.row?.end}/></label>
          <label className="flex min-h-10 items-center gap-2 sm:col-span-2">
            <input type="checkbox" className="size-4 accent-primary" checked={draft.current}
              onChange={e=>setDraft({...draft,current:e.target.checked})}/><UiLabel>设为当前学期</UiLabel>
          </label>
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={()=>{setDraft(undefined);setError('');}}><UiLabel>取消</UiLabel></Button>
          <Button type="submit" disabled={busy}><UiLabel>{busy?'保存中…':'保存学期'}</UiLabel></Button>
        </div>
      </form>:<>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm"><UiLabel>当前学期</UiLabel> <strong className="text-primary"><UiLabel>{current?.code??'未设置'}</UiLabel></strong></p>
          <Button disabled={busy} onClick={()=>edit()}><UiLabel>新增学期</UiLabel></Button>
        </div>
        {rows.length?<ul className="min-h-0 divide-y overflow-y-auto border-t">
          {rows.map(row=><li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <div><p className="font-medium">{row.code}</p>
              <p className="mt-1 text-xs tabular-nums text-muted-foreground">{row.start} <UiLabel>至</UiLabel> {row.end}</p>
            </div>
            <div className="flex items-center gap-1">
              {!row.current && <Button size="sm" variant="outline" disabled={busy} onClick={()=>void save({
                action:'switch',id:row.id,version:row.version,previous:current?.id??null,
              })}><UiLabel>设为当前</UiLabel></Button>}
              <Button size="sm" variant="ghost" disabled={busy} aria-label={uiText('编辑学期 '+row.code)} onClick={()=>edit(row)}><UiLabel>编辑</UiLabel></Button>
            </div>
          </li>)}
        </ul>:<p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground"><UiLabel>暂无学期，请先新增学年和学期。</UiLabel></p>}
      </>}
    </DialogContent>
  </Dialog>;
}
