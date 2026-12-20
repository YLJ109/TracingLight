'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChartLine, RefreshCw } from 'lucide-react';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { AsyncState } from '@/components/ui/async-state';
import { PageFrame, Toolbar, ChoiceField, Pager } from '@/components/ui/workspace';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { QUESTION_TYPE_LABELS } from '@/lib/labels';
import { Chart } from '@/components/chart';
import { TaskDetails, type Task } from '@/features/admin/task-details';

const labels:Record<string,string>={pending:'排队中',processing:'处理中',failed:'失败',completed:'已完成'};
interface Queue {
  stats:Record<string,number>;
  overTimeTrend:{date:string;pending:number;completed:number}[];
  list:Task[];
  pagination:{page:number;total:number;pageSize:number};
}

function QueueList() {
  const uiText=useUiText();
  const params=useSearchParams();
  const status=params.get('status')||'all';
  const page=Number(params.get('page'))||1;
  const [task,setTask]=useState<Task>();
  const [trend,setTrend]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const query=new URLSearchParams({page:String(page),pageSize:'20'});
  if (status!=='all') query.set('status',status);
  const {data,error,refresh}=useWorkspaceData<Queue>('/api/admin/grading-queue?'+query);
  function change(filter:string,next:number) {
    const search=new URLSearchParams({status:filter,page:String(next)});
    window.history.replaceState(null,'','?'+search);
  }
  const points=data?.overTimeTrend??[];
  const tones:Record<string,string>={
    pending:'bg-slate-400',processing:'bg-sky-500',failed:'bg-error',completed:'bg-primary',stuck:'bg-warning',
  };
  return <PageFrame>
    <section aria-label={uiText("任务概览")} className="grid grid-cols-3 gap-y-3 rounded-xl border bg-card py-3 shadow-xs sm:grid-cols-5 sm:divide-x">
      {Object.entries({...labels,stuck:'疑似卡住'}).map(([key,label])=>{
        const active=key===status;
        const metric=<>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className={'size-2 rounded-full '+tones[key]}/><UiLabel>{label}</UiLabel>
          </span>
          <strong className="mt-1 block text-xl font-semibold tabular-nums md:text-2xl">{data?.stats[key]??'—'}</strong>
        </>;
        return key==='stuck'?<div key={key} className="px-4">{metric}</div>:
          <button key={key} type="button" aria-label={uiText('筛选'+label)} aria-pressed={active}
            onClick={()=>change(active?'all':key,1)} className="px-4 text-left hover:text-primary aria-pressed:text-primary aria-pressed:[&_span]:font-semibold">
            {metric}
          </button>;
      })}
    </section>
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
    <Toolbar className="rounded-none border-0 border-b shadow-none">
      <ChoiceField className="w-full sm:w-40" label={uiText("任务状态")} value={status} onChange={value=>change(value,1)}
        options={[{value:'all',label:'全部状态'},...Object.entries(labels).map(([value,label])=>({value,label}))]}/>
      {status!=='all' && <Button variant="ghost" size="sm" onClick={()=>change('all',1)}><UiLabel>重置</UiLabel></Button>}
      <Button variant="outline" disabled={!data||!!error} onClick={()=>setTrend(true)}><ChartLine/><UiLabel>近 7 天趋势</UiLabel></Button>
      <Button className="ml-auto" variant="outline" disabled={refreshing} onClick={async()=>{
        setRefreshing(true);
        try {await refresh();} finally {setRefreshing(false);}
      }}><RefreshCw/><UiLabel>{refreshing?'刷新中…':'刷新'}</UiLabel></Button>
    </Toolbar>
    {error?<AsyncState state="error" error={uiText(error)} onRetry={refresh}/>:!data?<AsyncState state="loading"/>:
      !data.list.length?<AsyncState state="empty" emptyTitle="暂无符合条件的批改任务"/>:
        <Table stackOnMobile containerClassName="max-md:max-h-none md:max-h-[max(15rem,calc(100dvh-21rem))]">
          <TableHeader><TableRow>
            {['任务','学生','作业 / 课程','题目','状态','得分','操作'].map(name=><TableHead key={name}>{name}</TableHead>)}
          </TableRow></TableHeader>
          <TableBody>{data.list.map(item=><TableRow key={item.id} className="max-md:grid-cols-[auto_1fr_auto] max-md:items-center">
            <TableCell className="text-muted-foreground">#{item.id}</TableCell>
            <TableCell>{item.studentName||'—'}</TableCell>
            <TableCell title={item.assignmentTitle??undefined} className="truncate font-medium max-md:col-span-3 max-md:row-start-2 md:max-w-52">{item.assignmentTitle||'—'}
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.courseName||'—'}</p>
            </TableCell>
            <TableCell title={item.questionContent} className="min-w-0 max-md:col-span-3 max-md:row-start-3 md:max-w-64"><span className="line-clamp-2 whitespace-normal [overflow-wrap:anywhere]">{item.questionContent||'—'}</span>
              <p className="mt-0.5 text-xs text-muted-foreground"><UiLabel>{QUESTION_TYPE_LABELS[item.questionType]??item.questionType}</UiLabel></p>
            </TableCell>
            <TableCell>
              <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm">
                <span className={'size-2 rounded-full '+tones[item.status]}/><UiLabel>{labels[item.status]??item.status}</UiLabel>
              </span>
              {item.retryCount>0 && <p className="text-xs"><UiLabel>已重试</UiLabel> {item.retryCount} <UiLabel>次</UiLabel></p>}
            </TableCell>
            <TableCell className="max-md:col-span-2"><span className="md:hidden"><UiLabel>得分</UiLabel> </span>{item.totalScore??'—'} / {item.fullScore}</TableCell>
            <TableCell><Button variant="ghost" className="text-primary" size="sm" onClick={()=>setTask(item)}>
              <UiLabel>{item.status==='failed'?'失败原因':'详情'}</UiLabel></Button></TableCell>
          </TableRow>)}</TableBody>
        </Table>}
    {data && !error && <div className="border-t px-4 py-2">
      <Pager page={data.pagination.page} total={data.pagination.total} size={data.pagination.pageSize} onChange={n=>change(status,n)}/>
    </div>}
    </section>
    {task && !error && <TaskDetails task={task} status={labels[task.status]??task.status} close={()=>setTask(undefined)} refresh={refresh}/>}
    <Dialog open={trend} onOpenChange={setTrend}>
      <DialogContent>
        <DialogTitle><UiLabel>近 7 天批改趋势</UiLabel></DialogTitle>
        <p className="text-sm text-muted-foreground"><UiLabel>按任务创建日统计当前状态，包含全部课程。</UiLabel></p>
        <Chart className="h-64 w-full" label={uiText("每日排队与完成数量")} option={{
          tooltip:{trigger:'axis'},legend:{bottom:0},grid:{left:40,right:24,top:16,bottom:56},
          xAxis:{type:'category',data:points.map(p=>p.date.slice(5))},yAxis:{type:'value',minInterval:1},
          series:[{name:'排队中',type:'line',data:points.map(p=>p.pending),color:'#b45309'},
            {name:'已完成',type:'line',data:points.map(p=>p.completed),color:'#0f766e'}],
        }}/>
      </DialogContent>
    </Dialog>
  </PageFrame>;
}

export default function AdminGradingQueue() {
  return <Suspense fallback={<AsyncState state="loading"/>}><QueueList/></Suspense>;
}
