'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { useState } from 'react';
import { Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StudentTaskDirectory } from '@/features/learning/student-task-directory';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { formatDateTime } from '@/lib/date';
import { states, order, workState, compareWork, type Work } from './work-state';

const labels=Object.fromEntries(order.map(key=>[key,states[key][0]]));

export function StudentList() {
  const uiText=useUiText();
  const list = useWorkspaceData<{data:Work[]}>('/api/student/assignments',60000);
  const peer = useWorkspaceData<{data:{targets?:unknown[]}[]}>('/api/student/peer-review');
  const [initialTime] = useState(Date.now);
  const [reports,setReports]=useState(false);
  const now = list.now || initialTime;
  const pending=peer.error ? undefined : peer.data?.data.reduce((n,row)=>n+(row.targets?.length??0),0);
  const tasks=(list.data?.data ?? []).filter(a=>!!a.is_lab_report===reports).map(a=>({a,state:workState(a,now)})).sort(compareWork).map(({a,state})=>{
    const [,tone,action]=states[state];
    const upcoming=state==='upcoming';
    const date=upcoming?a.start_time:a.end_time;
    return {
      id:a.id, title:a.title, courseId:a.course_id, course:a.course_name,
      detail:a.is_lab_report?'文件提交':a.question_count+' 题', badge:a.is_lab_report?'实验报告':undefined, state,tone,action,
      schedule:date?formatDateTime(date)+(upcoming?' 开放':' 截止'):'未设截止时间',
      extra:a.grades_published && a.my_score!=null ?
        <span className="font-medium text-foreground"><UiLabel>得分</UiLabel> {a.my_score} / {a.total_score}</span>:null,
      active:state==='pending'||state==='returned',
      href:'/student/assignments/'+a.id+(state==='returned'?'?redo=true':''),
    };
  });
  return <div className="space-y-4 md:space-y-3"><div className="flex gap-4 border-b" aria-label={uiText('作业类型')}>
    {[false,true].map(lab=><button type="button" key={String(lab)} aria-pressed={reports===lab} onClick={()=>setReports(lab)}
      className="border-b-2 border-transparent py-2.5 text-sm text-muted-foreground aria-pressed:border-primary aria-pressed:font-semibold aria-pressed:text-primary"><UiLabel>{lab?'实验报告':'普通作业'}</UiLabel></button>)}
  </div><StudentTaskDirectory key={String(reports)} kind="作业" placeholder={uiText(reports?"搜索实验报告或课程":"搜索作业或课程")} tasks={tasks} statuses={labels}
    pageSize={12} loading={!list.data} error={uiText(list.error)} refresh={async()=>{await Promise.all([list.refresh(),peer.refresh()]);}}
    secondary={<Button variant="ghost" className="relative px-2 text-primary max-md:size-11" asChild>
      <Link href="/student/peer-review" title={uiText(peer.error?'互评数量加载失败，进入查看':'生生互评')}>
        <Users/><span className="max-md:sr-only"><UiLabel>生生互评</UiLabel></span>
        {!!pending && <span className="rounded-full bg-accent px-1.5 text-xs tabular-nums max-md:absolute max-md:right-0 max-md:top-0">{pending}</span>}
      </Link>
    </Button>}/></div>;
}
