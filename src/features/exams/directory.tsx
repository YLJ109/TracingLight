'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import Link from 'next/link';
import { Plus, RefreshCw } from 'lucide-react';
import { PageFrame,Toolbar,SearchField,ChoiceField,Pager } from '@/components/ui/workspace';
import { Button } from '@/components/ui/button';
import { AsyncState } from '@/components/ui/async-state';
import { Table,TableHeader,TableHead,TableRow,TableCell,TableBody } from '@/components/ui/table';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { formatDateTime } from '@/lib/date';
import { ExamActions, type Exam } from './exam-actions';

const states:Record<string,string>={draft:'草稿',scheduled:'已排期',active:'进行中',closed:'已结束',
  open:'可进入',upcoming:'未开考',in_progress:'作答中',submitted:'已交卷',result:'成绩已公布'};
function countdown(target:string,now:number) {
  const secs=Math.max(0,Math.ceil((Date.parse(target)-now)/1000));
  if (!now || !secs) return '正在核对时间';
  return secs>=86400?Math.floor(secs/86400)+' 天 '+Math.floor(secs%86400/3600)+' 小时':
    [Math.floor(secs/3600),Math.floor(secs%3600/60),secs%60].map(n=>String(n).padStart(2,'0')).join(':');
}

export function ExamDirectory({role}:{role:'teacher'|'student'}) {
  const uiText=useUiText();
  const teacher=role==='teacher';
  const [q,setQ]=useState('');
  const [course,setCourse]=useState('');
  const [group,setGroup]=useState('');
  const [state,setState]=useState('');
  const [page,setPage]=useState(1);
  const {data,error,refresh,now}=useWorkspaceData<{exams:Exam[];classes?:{id:number;name:string}[]}>('/api/'+role+'/exams',15000);
  const exams=data?.exams??[];
  const courses=new Map(exams.map(e=>[String(e.course_id),e.course_name]));
  const rows=exams.filter(e=>(!course||String(e.course_id)===course)&&(!state||(teacher?e.status:e.state)===state)
    && (!group||e.class_ids?.includes(Number(group))) && e.title.toLowerCase().includes(q.trim().toLowerCase()));
  const current=Math.min(page,Math.ceil(rows.length/15)||1);
  function select(name:string,value:string,update:(v:string)=>void,options:[string,string][]) {
    return <ChoiceField className="w-32 min-w-0 max-md:w-full max-md:min-h-11 max-md:px-2 [&_[data-slot=select-value]]:truncate" label={name} value={value||'all'}
      onChange={v=>{update(v==='all'?'':v);setPage(1);}}
      options={[{label:'全部'+name,value:'all'},...options.map(([value,label])=>({value,label}))]}/>;
  }
  return <PageFrame>
    <Toolbar className="max-md:grid max-md:grid-cols-2 max-md:[&>[data-slot=button]]:h-11">
      <SearchField className="w-full max-md:col-span-2 max-md:[&_input]:h-11 md:w-52" placeholder={uiText("搜索考试名称")} value={q} onChange={e=>{setQ(e.target.value);setPage(1);}}/>
      <UiLabel>{select('课程',course,setCourse,[...courses])}</UiLabel>
      {teacher && select('班级',group,setGroup,(data?.classes??[]).map(c=>[String(c.id),c.name]))}
      {select('状态',state,setState,(teacher?['draft','scheduled','active','closed']:['upcoming','open','in_progress','submitted','result','closed']).map(k=>[k,states[k]]))}
      <Button variant="ghost" onClick={()=>{setQ('');setCourse('');setGroup('');setState('');setPage(1);}}><UiLabel>重置</UiLabel></Button>
      <Button variant="outline" onClick={refresh}><RefreshCw/><UiLabel>刷新</UiLabel></Button>
      {teacher && <Button asChild className="md:ml-auto"><Link href="/teacher/exams/new"><Plus/><UiLabel>新建考试</UiLabel></Link></Button>}
    </Toolbar>
    {error?<AsyncState state="error" error={uiText(error)} onRetry={refresh}/>:!data?<AsyncState state="loading"/>:
      !rows.length?<AsyncState state="empty" emptyTitle={exams.length?'没有匹配的考试':'暂无考试'}/>:
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table stackOnMobile>
          <TableHeader><TableRow>
            <TableHead><UiLabel>考试 / 课程</UiLabel></TableHead><TableHead><UiLabel>开考时间</UiLabel></TableHead><TableHead><UiLabel>状态</UiLabel></TableHead>
            <TableHead><UiLabel>{teacher?'交卷 / 报考':'时间安排'}</UiLabel></TableHead><TableHead className="text-right"><UiLabel>操作</UiLabel></TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.slice((current-1)*15,current*15).map(e=>{
            const status=teacher?e.status:e.state;
            const path='/'+role+'/exams/'+e.id;
            return <TableRow key={e.id} className="max-md:grid-cols-2">
              <TableCell className="break-all max-md:col-span-2">
                <Link className="font-semibold hover:text-primary" href={path}>{e.title}</Link>
                <p className="mt-1 text-xs text-muted-foreground">{e.course_name} · {e.total_score} <UiLabel>分</UiLabel></p>
              </TableCell>
              <TableCell className="whitespace-nowrap">{formatDateTime(e.start_at)}
                <p className="mt-1 text-xs text-muted-foreground"><UiLabel>{e.time_mode==='window'?'开放窗口':'定时开考'}</UiLabel> · {e.duration} <UiLabel>分钟</UiLabel></p>
              </TableCell>
              <TableCell className="max-md:text-right"><span className={['open','active','in_progress','result'].includes(status)?'font-medium text-primary':'text-muted-foreground'}><UiLabel>{states[status]}</UiLabel></span></TableCell>
              <TableCell className="whitespace-nowrap max-md:col-span-2">
                {teacher?<><span className="md:hidden"><UiLabel>交卷 / 报考</UiLabel> </span>{e.submitted_count} / {e.enrolled_count}</>:
                  status==='upcoming'?'距开考 '+countdown(e.start_at,now):status==='in_progress' && e.attempt_deadline?'剩余 '+countdown(e.attempt_deadline,now):
                    status==='submitted'?'等待公布':e.end_at?formatDateTime(e.end_at)+' 截止':'—'}
              </TableCell>
              <TableCell className="max-md:col-span-2 max-md:[&_[data-slot=button]]:min-h-11">
                {teacher?<ExamActions exam={e} refresh={refresh}/>:<div className="flex justify-end">
                  <Button variant={['open','in_progress','result'].includes(status)?'default':'outline'} asChild>
                    <Link href={path+(['result','submitted'].includes(status)?'/result':'')}>
                      <UiLabel>{status==='result'?'查看成绩':status==='in_progress'?'继续考试':status==='open'?'进入考试':'查看详情'}</UiLabel>
                    </Link>
                  </Button>
                </div>}
              </TableCell>
            </TableRow>;
          })}</TableBody>
        </Table>
      </div>}
    {data&&!error&&<Pager page={current} size={15} total={rows.length} onChange={setPage}/>}
  </PageFrame>;
}
