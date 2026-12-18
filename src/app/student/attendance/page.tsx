'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PageFrame, HistoryPages } from '@/components/ui/workspace';
import { Suspense, useState, useEffect } from 'react';
import { ClassroomPanel } from '@/components/classroom-panel';
import { attendanceCode, attendanceRows } from '@/lib/classroom';
import { AttendanceScanner } from '@/components/attendance-scanner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { useAttendanceLocation, remaining, stamp, type Session } from '@/hooks/use-attendance';

interface Row extends Session { correction:string|null; courseName:string; signedAt:number|null; originalAt:number|null }

export default function AttendancePage() {
  return <PageFrame>
    <Suspense fallback="加载课堂活动…"><StudentClassroom/></Suspense>
  </PageFrame>;
}

function StudentClassroom() {
  const params=useSearchParams();
  const raw=params.get('course_id');
  const id=Number(raw);
  if (raw!==null&&(!Number.isSafeInteger(id)||id<=0)) return <Link href="/student/courses"><UiLabel>课程编号无效，返回我的课程</UiLabel></Link>;
  return <>
    {id>0 && <div className="flex items-center justify-between text-sm text-primary">
      <Link className="py-2" href={'/student/courses?course_id='+id}><UiLabel>返回本课</UiLabel></Link>
      <Link className="py-2" href="/student/attendance"><UiLabel>全部课堂活动</UiLabel></Link>
    </div>}
    <ClassroomPanel key={id} studentCourseId={id}><StudentAttendance courseId={id}/></ClassroomPanel>
  </>;
}

function StudentAttendance({courseId}:{courseId:number}) {
  const uiText=useUiText();
  const [page,setPage]=useState(1);
  const { locating, requestLocation } = useAttendanceLocation();
  const { data,now,busy,error,refresh,submit } = useWorkspaceData<{sessions:Row[]}>('/api/attendance?page='+page+(courseId?'&course_id='+courseId:''),5000);
  const [codes,setCodes] = useState<Record<number,string>>({});
  useEffect(()=>{
    const readCode=()=>{
      const match=attendanceCode(window.location.hash);
      if(!match)return;
      setCodes(prev=>({...prev,[match.sessionId]:match.code}));
      window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search);
    };
    readCode();
    window.addEventListener('hashchange',readCode);
    return ()=>window.removeEventListener('hashchange',readCode);
  },[]);
  const [expanded,setExpanded] = useState(false);
  const {pending,history}=attendanceRows(data?.sessions??[],now);
  return <>
    {error && <button role="alert" onClick={refresh}><UiLabel>{error}</UiLabel> <UiLabel>· 重试</UiLabel></button>}
    {!data && !error && '正在加载签到记录…'}
    {data && !data.sessions.length && <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground"><UiLabel>暂无课堂签到</UiLabel></p>}
    {pending.map(s=>{
      const code = codes[s.id] || '';
      return <section key={s.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-primary/25 bg-card p-4 shadow-sm">
        <div><h2 className="font-semibold">{s.courseName}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{stamp(s.startedAt)} · <UiLabel>{s.coded?'签到码':'普通签到'}</UiLabel><UiLabel>{s.located?' · 需定位，限 200 米':''}</UiLabel></p>
        </div>
          <form className="flex w-full flex-wrap items-center gap-2 sm:w-auto" onSubmit={async e=>{
            e.preventDefault();
            const location=s.located?await requestLocation():undefined;
            if(location===null)return;
            await submit({action:'sign',sessionId:s.id,code,location},'签到成功',
              ()=>setCodes(prev=>({...prev,[s.id]:''})),
              latest=>latest.sessions.find(row=>row.id===s.id && row.originalAt!==null &&
                row.originalAt>0 && row.signedAt===row.originalAt)?.id);
          }}>
            <b className="tabular-nums text-primary">{remaining(s.endsAt,now)}</b>
            {s.coded && <AttendanceScanner sessionId={s.id} disabled={locating || busy}
              onCode={value=>setCodes(prev=>({...prev,[s.id]:value}))}/>}
            {s.coded && <Input className="min-w-20 flex-1 sm:w-32 sm:flex-none" aria-label={uiText(s.courseName+'签到码')} placeholder={uiText("六位码")} inputMode="numeric" maxLength={6}
              disabled={locating || busy} value={code} onChange={e=>setCodes({...codes,[s.id]:e.target.value.replace(/[^0-9]/g,'')})}/>}
            <Button disabled={busy || locating || (s.coded && code.length!==6)}><UiLabel>{locating && s.located ? '定位中…' : '立即签到'}</UiLabel></Button>
          </form>
      </section>;
    })}
    {history.length>0 && <section className="rounded-xl border bg-card px-4">
      <header className="flex items-center justify-between border-b py-3">
        <h2 className="text-sm font-semibold"><UiLabel>签到记录</UiLabel></h2>
        <span className="text-xs text-muted-foreground"><UiLabel>最近</UiLabel> {history.length} <UiLabel>次</UiLabel></span>
      </header>
      <ul className="divide-y">
        {(expanded?history:history.slice(0,5)).map(row=><li key={row.id} className="flex items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="break-words text-sm font-medium">{row.courseName}</p>
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">{stamp(row.signedAt??row.startedAt)}</p>
          </div>
          <span className={'shrink-0 text-sm '+(row.signedAt?'text-teal-600':'text-amber-600')}><UiLabel>{row.correction==='leave'?'请假':row.correction==='present'?'教师确认到课':row.signedAt?'已签到':'未签到'}</UiLabel></span>
        </li>)}
      </ul>
      {history.length>5 && <Button className="mb-2 w-full" variant="ghost" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        <UiLabel>{expanded?'收起记录':'查看全部记录'}</UiLabel>
      </Button>}
    </section>}
    <HistoryPages page={page} more={data?.sessions.length===50} onChange={setPage}/>
  </>;
}
