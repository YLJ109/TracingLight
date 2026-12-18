'use client';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { SegmentedControl } from '@/components/ui/segmented-control';

import { downloadCsv } from '@/lib/csv';
import { HistoryPages, PageFrame, SearchField, ChoiceField } from '@/components/ui/workspace';
import { CourseNavigation } from '@/features/courses/course-navigation';
import { useParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ClassroomPanel } from '@/components/classroom-panel';
import { RefreshCw } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { Button } from '@/components/ui/button';
import { SetActiveNav } from '@/components/app-shell';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import Image from 'next/image';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { useAttendanceLocation, remaining, stamp, type Session } from '@/hooks/use-attendance';

interface Round extends Session {
  code:string|null;
  members:{id:number; name:string; username:string; correction:string|null; revision:number; originalAt:number|null; signedAt:number|null}[];
}

const statuses = {original:'原始记录',present:'补签到课',leave:'请假',absent:'缺勤'};
const options = Object.entries(statuses).map(([value,label])=>({value,label}));

function downloadRoster(round:Round) {
  const rows = [['姓名','账号','状态','原签到时间','调整时间'],...round.members.map(m=>[
    m.name,m.username,m.correction==='leave'?'请假':m.signedAt?'到课':'缺勤',
    m.originalAt?stamp(m.originalAt):'',m.revision?stamp(m.revision):'',
  ])];
  downloadCsv('课堂签到-'+round.id+'.csv',rows);

}

export default function CoursePage() {
  const { id } = useParams<{id:string}>();
  return <Classroom key={id} courseId={Number(id)}/>;
}

function Classroom({courseId}:{courseId:number}) {
  const uiText=useUiText();
  const [page,setPage]=useState(1);
  const { locating, requestLocation } = useAttendanceLocation();
  const {data,now,error,busy,refresh,submit} = useWorkspaceData<{courseName:string; sessions:Round[]}>('/api/attendance?course_id='+courseId+'&page='+page,5000);
  const [located,setLocated]=useState(false);
  const [coded,setCoded] = useState(true);
  const [minutes,setMinutes] = useState(5);
  const [selected,setSelected] = useState<number>();
  const [absent,setAbsent] = useState(false);
  const active = data?.sessions.find(s=>s.endsAt>now);
  const current = data?.sessions.find(s=>s.id===selected) ?? data?.sessions[0];
  const signed = current?.members.filter(m=>m.signedAt!==null).length ?? 0;
  const leave = current?.members.filter(m=>m.correction==='leave').length ?? 0;
  const total = (current?.members.length ?? 0)-leave;
  const live = current && current.endsAt>now;
  const [query,setQuery]=useState('');
  const members=current?.members.filter(m=>(!absent || (!m.signedAt && m.correction!=='leave')) &&
    m.name.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  return <PageFrame>
    <SetActiveNav href="/teacher/courses"/>
    <Suspense><CourseNavigation courseId={courseId} title={uiText(data?.courseName || '课堂签到')}/></Suspense>
    <Suspense fallback="加载课堂活动…"><ClassroomPanel courseId={courseId}>
    {error && <button role="alert" onClick={refresh}><UiLabel>{error}</UiLabel> <UiLabel>· 重试</UiLabel></button>}
    <UiLabel>{!data && !error && '正在加载签到记录…'}</UiLabel>
    {data && !error && <>
      <section className="overflow-hidden rounded-xl border bg-card px-4 pb-4 shadow-xs">
        <h2 className="-mx-4 flex items-center gap-2 border-b bg-primary/[0.035] px-4 py-3 font-semibold">
          <FeatureIcon name="classroom" className="size-6"/><UiLabel>课堂签到</UiLabel>
        </h2>
        {active ? <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <div><p className="text-xs text-muted-foreground"><UiLabel>{active.coded?'六位签到码':'普通签到'}</UiLabel><UiLabel>{active.located?' · 定位 200 米':''}</UiLabel></p>
            <strong className="text-3xl tracking-widest"><UiLabel>{active.code || '签到中'}</UiLabel></strong></div>
          <div className="text-center"><p className="text-xs text-muted-foreground"><UiLabel>剩余时间</UiLabel></p><b className="text-2xl tabular-nums">{remaining(active.endsAt,now)}</b></div>
          <div className="flex flex-wrap gap-2 max-sm:[&_button]:h-11">
            {active.code && <Dialog>
              <DialogTrigger asChild><Button variant="outline"><UiLabel>签到二维码</UiLabel></Button></DialogTrigger>
              <DialogContent>
                <DialogTitle>{data.courseName} <UiLabel>· 扫码签到</UiLabel></DialogTitle>
                <Image unoptimized width={320} height={320} className="mx-auto" alt={uiText("签到二维码")}
                  src={'/api/attendance?course_id='+courseId+'&qr='+active.id}
                  onError={()=>toast.error(localMessage('二维码生成失败，请使用六位签到码'))}/>
                <p className="text-center text-sm"><UiLabel>请用已登录且能访问本站的设备扫码，或输入</UiLabel> {active.code}</p>
              </DialogContent>
            </Dialog>}
            <Button variant="secondary" onClick={()=>{setSelected(active.id);setAbsent(false);setQuery('');}}><UiLabel>实时名单</UiLabel></Button>
            <Button disabled={busy} variant="destructive" onClick={()=>{
              if (window.confirm(localMessage('确定提前结束本次签到？结束后学生无法继续签到。'))) void submit({action:'end',sessionId:active.id},'已结束签到');
            }}><UiLabel>结束签到</UiLabel></Button>
          </div>
        </div> : <fieldset disabled={locating || busy} className="mt-4 flex min-w-0 flex-wrap items-center gap-3">
          <SegmentedControl label={uiText("签到方式")} className="max-sm:w-full max-sm:[&_button]:h-11" value={coded} onChange={setCoded}
            options={[{value:false,label:'普通签到'},{value:true,label:'签到码'}]}/>
          <SegmentedControl label={uiText("签到时长")} className="max-sm:w-full max-sm:[&_button]:h-11 max-sm:[&_button]:px-0" value={minutes} onChange={setMinutes}
            options={[2,5,10,15].map(value=>({value,label:value+' 分钟'}))}/>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={located} onChange={e=>setLocated(e.target.checked)}/><UiLabel>定位签到 · 200 米</UiLabel></label>
          <Button className="ml-auto max-sm:h-11 max-sm:grow" disabled={page!==1 || busy || !!error}
            onClick={async()=>{
              const location=located?await requestLocation():undefined;
              if(location===null)return;
              const next=await submit({action:'start',courseId,minutes,coded,location},'已发起签到');if(next){setSelected(next);setAbsent(false);setQuery('');}}}><UiLabel>{locating ? '定位中…' : '发起签到'}</UiLabel></Button>
        </fieldset>}
      </section>
      <HistoryPages page={page} more={data.sessions.length===30} onChange={n=>{setSelected(undefined);setAbsent(false);setQuery('');setPage(n);}}/>
      {current ? <div className="grid items-start gap-4 md:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="order-last md:order-first rounded-xl border bg-card p-3">
          <h2 className="mb-2 flex items-center gap-2 font-semibold"><FeatureIcon name="calendar" className="size-6"/><UiLabel>签到记录</UiLabel></h2>
          <div className="max-h-80 space-y-1 overflow-y-auto">{data.sessions.map(s=><button key={s.id} onClick={()=>{setSelected(s.id);setAbsent(false);setQuery('');}}
            className={'w-full rounded-lg p-2 text-left text-sm '+(current.id===s.id?'bg-primary/10 text-primary':'hover:bg-muted')}>
            {stamp(s.startedAt)}<span className="mt-1 block text-xs"><UiLabel>{s.endsAt>now?'进行中':'已结束'}</UiLabel> · {s.members.filter(m=>m.signedAt).length}/{s.members.length} <UiLabel>人</UiLabel></span>
          </button>)}</div>
        </aside>
        <section className="rounded-xl border bg-card p-4 shadow-xs">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-semibold"><UiLabel>到课</UiLabel> {signed} / {total} <UiLabel>· 请假</UiLabel> {leave}</h2>
            <span className="text-sm text-primary"><UiLabel>到课率</UiLabel> {total?Math.round(100*signed/total)+'%':'—'}</span>
            <Button size="sm" variant="outline" className="ml-auto" onClick={()=>setAbsent(!absent)}><UiLabel>{absent?'查看全部':'未签 '+(total-signed)}</UiLabel></Button>
            {!live && <Button size="sm" variant="outline" onClick={()=>downloadRoster(current)}><UiLabel>导出名单</UiLabel></Button>}
            <Button size="icon" variant="ghost" aria-label={uiText("刷新名单")} onClick={refresh}><RefreshCw size={16}/></Button>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{width:(total?signed/total*100:0)+'%'}}/></div>
        <div className="mt-3">
          <SearchField className="w-full sm:w-64" aria-label={uiText("搜索签到名单")} placeholder={uiText("搜索学生姓名")} value={query} onChange={e=>setQuery(e.target.value)}/>
        </div>
        <div className="mt-2 max-h-96 divide-y overflow-auto">
        {!members.length && <p className="py-8 text-center text-sm text-muted-foreground"><UiLabel>{absent&&total===signed?'没有未签学生':'当前条件下没有学生'}</UiLabel></p>}
        {members.map(m=>
            <div key={m.id} className="flex flex-wrap items-center gap-3 py-3 text-sm"><div className="min-w-0 break-all"><b>{m.name}</b><span className="block text-xs text-muted-foreground">{m.username}</span></div>
              <span className={'ml-auto shrink-0 tabular-nums '+(m.signedAt?'text-teal-600':'text-amber-600')}><UiLabel>{m.correction==='leave'?'请假':m.signedAt?stamp(m.signedAt):live?'待签到':'缺勤'}</UiLabel></span>
              {!live && <ChoiceField label={uiText(m.name+' 考勤调整')} className="w-32" disabled={busy||!!error}
                value={m.correction??'original'} options={options} onChange={status=>{
                  if (confirm(localMessage('确认调整 '+m.name+' 的考勤为「'+options.find(o=>o.value===status)?.label+'」？')))
                    void submit({action:'correct',sessionId:current.id,studentId:m.id,status,revision:m.revision},'考勤已更新');
                }}/>}
            </div>)}
          </div>
        </section>
      </div> : <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground"><UiLabel>暂无签到记录</UiLabel></p>}
    </>}
    </ClassroomPanel></Suspense>
  </PageFrame>;
}
