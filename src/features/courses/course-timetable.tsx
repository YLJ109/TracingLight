'use client';

import { useState, type FormEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AsyncState } from '@/components/ui/async-state';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { apiFetch } from '@/lib/api-fetch';
import { ConfirmAction } from '@/features/admin/confirm-action';
import { Label as UiLabel } from '@/i18n/locale';
import { day, days, groups, isoDay, occurs, periods, periodSpan, recurrence, timeStatus, weekStart, zone, type Slot } from '@/lib/timetable';

type Timetable={name:string;editable:boolean;rows:Slot[];term?:{start:string;end:string}};
const date=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',timeZone:'UTC'});
const palette=['border-teal-200 bg-teal-50 text-teal-950','border-sky-200 bg-sky-50 text-sky-950',
  'border-violet-200 bg-violet-50 text-violet-950','border-amber-200 bg-amber-50 text-amber-950'];
const control='mt-1 h-10 w-full rounded-md border bg-background px-2 text-sm';
type View='week'|'list';

export function CourseTimetable({courseId,courses=[]}:{courseId?:number;courses?:{id:number;name:string}[]}) {
  const [open,setOpen]=useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button variant="outline" className="max-md:min-h-11"><CalendarDays/><span>课程表</span></Button></DialogTrigger>
    <DialogContent className="max-h-[92dvh] grid-rows-[auto_minmax(0,1fr)] overflow-hidden p-4 sm:max-w-[1060px] sm:p-6">
      <DialogTitle>课程表</DialogTitle>
      <DialogDescription className="sr-only">按十个节次显示每周的课程安排</DialogDescription>
      {open&&<div className="min-h-0 min-w-0 overflow-y-auto"><Schedule courseId={courseId} courses={courses}/></div>}
    </DialogContent>
  </Dialog>;
}

function Schedule({courseId,courses}:{courseId?:number;courses:{id:number;name:string}[]}) {
  const url=courseId?'/api/courses/'+courseId+'/timetable':'/api/student/timetable';
  const {data,error,now,refresh}=useWorkspaceData<Timetable>(url,30000);
  const [clock]=useState(Date.now);
  const [offset,setOffset]=useState(0);
  const [selected,setSelected]=useState(0);
  const [view,setView]=useState<View>(()=>matchMedia('(max-width: 640px)').matches?'list':'week');
  const [editing,setEditing]=useState<Slot|null>();
  const [frequency,setFrequency]=useState('every');
  const [custom,setCustom]=useState(false);
  const [saving,setSaving]=useState(false);
  const [issue,setIssue]=useState('');
  const [cancelSlot,setCancelSlot]=useState(false);
  const beijing=(now||clock)+zone;
  const today=Math.floor(beijing/day)*day;
  const monday=weekStart(today)+offset*7*day;
  const all=data?.rows??[];
  const names=[...new Set(all.map(row=>row.course_id))].sort((a,b)=>a-b);
  const rows=selected?all.filter(row=>row.course_id===selected):all;
  const thisWeek=days.map((label,i)=>({label,day:monday+i*day,rows:rows.filter(row=>occurs(row,monday+i*day))}));
  const weekCount=thisWeek.reduce((total,entry)=>total+entry.rows.length,0);
  const editingSpan=editing?periodSpan(editing):null;
  const editingRule=recurrence(editing?.week_pattern??null);
  const weekNumber=data?.term?Math.floor((monday-weekStart(Date.parse(data.term.start)))/(day*7))+1:null;

  function startEdit(slot:Slot|null) {
    setIssue('');
    setEditing(slot);
    setFrequency(recurrence(slot?.week_pattern??null).frequency);
    const span=slot?periodSpan(slot):null;
    setCustom(!!slot&&(!span||periods[span.first][0]!==slot.start_time.slice(0,5)||periods[span.last][1]!==slot.end_time.slice(0,5)));
  }

  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(saving) return;
    const field=new FormData(e.currentTarget);
    const end=Number(field.get('endPeriod')),start=Number(field.get('startPeriod'));
    if (!custom&&!groups.some(group=>start>=group.start&&end<group.end&&end>=start)) {
      setIssue('请在同一个时段内选择连续节次，结束节次须晚于或等于开始节次。');
      return;
    }
    setSaving(true);setIssue('');
    try {
      const res=await apiFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        id:editing?.id,day_of_week:Number(field.get('weekday')??1),location:field.get('location'),
        start_time:custom?field.get('start'):periods[start][0],end_time:custom?field.get('end'):periods[end][1],
        frequency,from:field.get('from')||undefined,until:field.get('until')||undefined,
      })});
      const payload=await res.json();
      if(!res.ok) throw new Error(payload.error||'保存失败');
      setEditing(undefined);
      await refresh();
    } catch(error) {setIssue(error instanceof Error?error.message:'保存失败，请重试');}
    finally {setSaving(false);}
  }

  async function removeSlot(){
    if (!editing||saving) return;
    setSaving(true);
    setIssue('');
    try {
      const res=await apiFetch(url,{method:'DELETE',body:JSON.stringify({id:editing.id})});
      if (!res.ok) throw new Error((await res.json()).error||'取消课时失败');
      setCancelSlot(false);
      setEditing(undefined);
      await refresh();
    } catch (error) {
      setCancelSlot(false);
      setIssue(error instanceof Error?error.message:'取消课时失败，请重试');
    } finally {setSaving(false);}
  }

  if(error) return <AsyncState state="error" error={error} onRetry={refresh}/>;
  if(!data) return <AsyncState state="loading"/>;

  function lesson(slot:Slot,dateValue:number,compact=false) {
    const status=timeStatus(slot,dateValue,beijing);
    const details=<>
      <strong className="block break-words text-sm leading-snug">{slot.courseName}</strong>
      <span className="flex items-center gap-1 text-xs leading-snug tabular-nums"><Clock3 className="size-3 shrink-0"/>{slot.start_time.slice(0,5)}–{slot.end_time.slice(0,5)}</span>
      {slot.location&&<span className="flex items-start gap-1 break-all text-xs leading-snug"><MapPin className="mt-px size-3 shrink-0"/>{slot.location}</span>}
      <span className={'mt-auto self-start rounded-md px-1.5 py-px text-[11px] '+(status==='授课中'?'bg-emerald-700 text-white':'bg-white/80 text-slate-700')}>{status}</span>
    </>;
    const classes='flex h-full min-w-0 flex-col items-start gap-1 rounded-lg border text-left '+(compact?'px-1.5 py-1.5 sm:px-2':'p-3')+' '+palette[names.indexOf(slot.course_id)%palette.length];
    return data?.editable?<button type="button" className={classes+' w-full hover:brightness-95'} onClick={()=>startEdit(slot)} aria-label={slot.courseName+' '+slot.start_time+' 调整课时'}>{details}</button>:<div className={classes}>{details}</div>;
  }

  const grid=thisWeek.map(entry=>{
    const placed=new Map<number,{slot:Slot;last:number}>();
    const extra:Slot[]=[];
    const used=new Set<number>();
    for(const slot of entry.rows) {
      const span=periodSpan(slot);
      if(!span||periods.slice(span.first,span.last+1).some((_,i)=>used.has(span.first+i))) {
        extra.push(slot);
      } else {
        placed.set(span.first,{slot,last:span.last});
        for(let i=span.first;i<=span.last;i++) used.add(i);
      }
    }
    return {...entry,placed,extra};
  });

  return <div className="space-y-4">
    {cancelSlot&&<ConfirmAction title="取消课时" action="确认取消" busy={saving} destructive
      onClose={()=>setCancelSlot(false)} onConfirm={()=>void removeSlot()}>
      <UiLabel>取消后，该课时及其重复安排会从师生课表移除。</UiLabel>
    </ConfirmAction>}
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div><p className="font-semibold">{data.name}</p><p className="text-sm text-muted-foreground">{date.format(monday)}–{date.format(monday+6*day)}{weekNumber!==null&&weekNumber>0&&monday<=Date.parse(data.term!.end)?' · 第 '+weekNumber+' 周':''} · {weekCount} 次课</p></div>
      <div className="flex flex-wrap items-center gap-1">
        <Button variant="ghost" size="icon" aria-label="上一周" onClick={()=>setOffset(n=>n-1)}><ChevronLeft/></Button>
        <Button variant="outline" size="sm" onClick={()=>setOffset(0)}>本周</Button>
        <Button variant="ghost" size="icon" aria-label="下一周" onClick={()=>setOffset(n=>n+1)}><ChevronRight/></Button>
        <Button variant="secondary" size="sm" onClick={()=>setView(v=>v==='week'?'list':'week')}>{view==='week'?'列表视图':'周视图'}</Button>
        {data.editable&&<Button size="sm" onClick={()=>startEdit(null)}>添加课时</Button>}
      </div>
    </header>
    {!courseId&&courses.length>1&&<label className="flex items-center gap-2 text-sm font-medium"><span>筛选课程</span>
      <select value={selected} onChange={e=>setSelected(Number(e.target.value))} className="min-w-0 rounded-md border bg-background px-2 py-2">
        <option value={0}>全部课程</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>}
    {editing!==undefined&&<form key={editing?.id??'new'} onSubmit={save} className="space-y-3 rounded-xl border bg-muted/30 p-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="text-sm">重复方式<select value={frequency} onChange={e=>setFrequency(e.target.value)} className={control}>
          <option value="every">每周</option><option value="odd">单周</option><option value="even">双周</option><option value="once">仅指定日期</option>
        </select></label>
        {frequency!=='once'&&<label className="text-sm">星期<select name="weekday" defaultValue={editing?.day_of_week||1} className={control}>{days.map((d,i)=><option key={d} value={i+1}>{d}</option>)}</select></label>}
        <label className="text-sm">{frequency==='once'?'上课日期':'生效日期'}<Input name="from" type="date" required={frequency==='once'||(frequency!=='every'&&!data.term)} defaultValue={editingRule.from??(frequency==='once'?isoDay(today):undefined)}/></label>
        {frequency!=='once'&&<label className="text-sm">结束日期<Input name="until" type="date" defaultValue={editingRule.until}/></label>}
        {custom?<>
          <label className="text-sm">开始<Input name="start" type="time" required defaultValue={editing?.start_time.slice(0,5)}/></label>
          <label className="text-sm">结束<Input name="end" type="time" required defaultValue={editing?.end_time.slice(0,5)}/></label>
        </>:<>
          <label className="text-sm">开始节次<select name="startPeriod" defaultValue={editingSpan?.first??0} className={control}>{periods.map(([start],i)=><option key={start} value={i}>{i+1} · {start}</option>)}</select></label>
          <label className="text-sm">结束节次<select name="endPeriod" defaultValue={editingSpan?.last??1} className={control}>{periods.map(([,end],i)=><option key={end} value={i}>{i+1} · {end}</option>)}</select></label>
        </>}
        <label className="text-sm">地点<Input name="location" maxLength={80} defaultValue={editing?.location??''}/></label>
        <Button type="button" variant="ghost" className="self-end" onClick={()=>setCustom(v=>!v)}>{custom?'使用节次':'自定义时间'}</Button>
      </div>
      {issue&&<p role="alert" className="text-sm text-destructive">{issue}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {editing&&<Button variant="outline" className="mr-auto text-destructive max-md:min-h-11" type="button" disabled={saving} onClick={()=>setCancelSlot(true)}><UiLabel>取消课时</UiLabel></Button>}
        <Button variant="ghost" className="max-md:min-h-11" type="button" disabled={saving} onClick={()=>setEditing(undefined)}><UiLabel>关闭编辑</UiLabel></Button>
        <Button className="max-md:min-h-11" disabled={saving}><UiLabel>{saving?'保存中…':'保存课时'}</UiLabel></Button>
      </div>
    </form>}
    {view==='week'?<>
      <div className="overflow-auto rounded-xl border bg-muted/25">
        <div className="grid min-w-[840px] grid-cols-[7rem_repeat(7,minmax(0,1fr))] grid-rows-[3rem_repeat(10,minmax(3.6rem,auto))]">
          <div className="grid place-items-center border-b border-r bg-muted text-xs font-semibold">节次</div>
          {grid.map(entry=><div key={entry.day} className={'grid place-content-center border-b border-r text-center text-sm '+(entry.day===today?'bg-accent font-semibold text-primary':'bg-card font-medium')}>
            {entry.label}<span className="text-xs font-normal text-muted-foreground">{date.format(entry.day)}</span>
          </div>)}
          {periods.map(([start,end],i)=><div key={start} style={{gridColumn:1,gridRow:i+2}} className="flex items-center gap-2 border-b border-r bg-card px-2">
            <span className="rounded bg-muted px-1 text-xs font-semibold tabular-nums">{i+1}</span>
            <div className="flex flex-col leading-tight"><span className="text-xs font-medium">{groups.find(g=>g.start<=i&&i<g.end)?.name}</span><span className="text-[11px] tabular-nums text-muted-foreground">{start}–{end}</span></div>
          </div>)}
          {grid.flatMap((entry,j)=>periods.map(([start],i)=><div key={j+':'+start} style={{gridColumn:j+2,gridRow:i+2}} className={'border-b border-r '+(entry.day===today?'bg-accent/35':'')}/>))}
          {grid.flatMap((entry,j)=>[...entry.placed].map(([first,{slot,last}])=>
            <div key={slot.id} style={{gridColumn:j+2,gridRow:(first+2)+' / '+(last+3)}} className="z-[1] min-w-0 p-1">{lesson(slot,entry.day,true)}</div>))}
        </div>
      </div>
      {!weekCount&&<p className="text-center text-sm text-muted-foreground">本周没有安排课程。</p>}
      {grid.some(entry=>entry.extra.length>0)&&<div className="space-y-3"><h3 className="text-sm font-semibold">其他时段与重叠安排</h3>
        {grid.flatMap(entry=>entry.extra.map(slot=><div key={slot.id} className="grid gap-1"><span className="text-xs text-muted-foreground">{entry.label} {date.format(entry.day)}</span>{lesson(slot,entry.day)}</div>))}
      </div>}
    </>:<div className="space-y-3">
      {!weekCount&&<p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">本周没有安排课程。</p>}
      {thisWeek.filter(entry=>entry.rows.length).map(entry=><section key={entry.day} className="space-y-2 rounded-xl bg-muted/35 p-3">
        <h3 className="text-sm font-semibold">{entry.label} <span className="text-xs font-normal text-muted-foreground">{date.format(entry.day)}</span></h3>
        <div className="grid gap-2 sm:grid-cols-2">{entry.rows.map(slot=><div key={slot.id}>{lesson(slot,entry.day)}</div>)}</div>
      </section>)}
    </div>}
  </div>;
}
