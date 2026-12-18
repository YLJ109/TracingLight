'use client';

import { useUiText } from '@/i18n/locale';
import type { Exam } from '@/features/exams/exam-actions';
import { StudentTaskDirectory } from '@/features/learning/student-task-directory';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { formatDateTime } from '@/lib/date';

const labels={in_progress:'作答中',open:'可进入',upcoming:'未开考',result:'成绩已公布',submitted:'已交卷',closed:'已结束'};
const priority=Object.keys(labels);

function countdown(target:string,now:number) {
  const secs=Math.max(0,Math.ceil((Date.parse(target)-now)/1000));
  if (!now || !secs) return '正在核对时间';
  if (secs>=86400) return Math.floor(secs/86400)+' 天 '+Math.floor(secs%86400/3600)+' 小时';
  return [Math.floor(secs/3600),Math.floor(secs%3600/60),secs%60].map(n=>String(n).padStart(2,'0')).join(':');
}

export default function StudentExamsPage() {
  const uiText=useUiText();
  const {data,error,refresh,now}=useWorkspaceData<{exams:Exam[]}>('/api/student/exams',15000);
  const tasks=[...(data?.exams??[])].sort((a,b)=>
    priority.indexOf(a.state)-priority.indexOf(b.state) ||
    (['open','upcoming','in_progress'].includes(a.state)?1:-1)*
    (Date.parse(a.attempt_deadline||a.start_at)-Date.parse(b.attempt_deadline||b.start_at))
  ).map(e=>{
    const state=e.state;
    const active=state==='in_progress'||state==='open';
    const result=state==='result'||state==='submitted';
    const deadline=state==='in_progress'?e.attempt_deadline:e.end_at;
    const extra=state==='in_progress' && deadline ? '剩余 '+countdown(deadline,now) :
      state==='upcoming' ? '距开考 '+countdown(e.start_at,now) :
      state==='submitted'?'等待公布':e.end_at?formatDateTime(e.end_at)+' 截止':'';
    return {
      id:e.id,title:e.title,courseId:e.course_id,course:e.course_name,state,active,
      detail:e.duration+' 分钟 · '+e.total_score+' 分',
      schedule:formatDateTime(e.start_at)+(e.time_mode==='window'?' 开放':' 开考'),
      extra, tone:active?'bg-accent text-primary':state==='result'?'bg-success/10 text-success':'bg-muted text-muted-foreground',
      href:'/student/exams/'+e.id+(result?'/result':''),
      action:state==='in_progress'?'继续考试':state==='open'?'进入考试':state==='upcoming'?'考试须知':state==='result'?'查看成绩':'查看详情',
    };
  });
  return <StudentTaskDirectory kind="考试" placeholder={uiText("搜索考试名称")} tasks={tasks} statuses={labels}
    pageSize={15} loading={!data} error={uiText(error)} refresh={refresh}/>;
}
