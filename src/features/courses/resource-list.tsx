import { Label as UiLabel } from '@/i18n/locale';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { formatDateTime } from '@/lib/date';
import { states } from '@/features/assignments/work-state';
import type { CourseDetail, Material } from './types';

const row='group flex min-h-16 items-center gap-3 py-3 text-sm focus-visible:outline-offset-2';
const examStates = {open:'可进入',upcoming:'未开考',in_progress:'作答中',result:'成绩已公布',submitted:'已交卷',closed:'已结束'};

export function MaterialRows({files,resume}:{files:Material[];resume?:number}) {
  return <ul className="divide-y">
    {files.map(file=>{
      const symbol=file.done?'check':file.type==='video'?'video':file.type==='slide'?'slides':'document';
      const next=file.id===resume;
      return <li key={file.id}><Link className={row} href={'/student/learn?course_id='+file.courseId+'&material_id='+file.id+'&from=courses'}>
        <FeatureIcon name={symbol} className="size-6"/>
        <div className="min-w-0 flex-1">
          <p className="break-words font-medium group-hover:text-primary">{file.title}</p>
          <p className="mt-1 text-xs text-muted-foreground"><UiLabel>{[file.required?'必学':'选学',
            file.minutes?file.minutes+' 分钟':'',file.done?'已学完':file.progress?'已学 '+file.progress+'%':''].filter(Boolean).join(' · ')}</UiLabel></p>
        </div>
        <span className={next?'shrink-0 rounded-lg bg-primary px-3 py-2 text-primary-foreground':'shrink-0 text-primary'}>
          <UiLabel>{file.done?'复习':file.progress?'继续学习':next?'开始学习':'打开'}</UiLabel>
        </span>
      </Link></li>;
    })}
  </ul>;
}

export function ResourceList({assignments=[],papers=[]}:Partial<Pick<CourseDetail,'assignments'|'papers'>>) {
  return <ul className="divide-y">
    {assignments.map(({a,state})=>{
      const [label,tone,action]=states[state];
      return <li key={'work'+a.id}><Link className={row} href={'/student/assignments/'+a.id+(state==='returned'?'?redo=true':'')}>
        <div className="min-w-0 flex-1">
          <p className="break-words font-medium group-hover:text-primary">{a.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className={'rounded px-1.5 py-0.5 '+tone}><UiLabel>{label}</UiLabel></span>
            <UiLabel>{a.grades_published && a.my_score!=null ? a.my_score+' / '+a.total_score+' 分' :
              state==='upcoming'?formatDateTime(a.start_time)+' 开放':formatDateTime(a.end_time)+' 截止'}</UiLabel>
          </div>
        </div>
        <span className="shrink-0 text-primary">{action}</span>
      </Link></li>;
    })}
    {papers.map(e=><li key={'exam'+e.id}><Link className={row} href={'/student/exams/'+e.id+(['submitted','result'].includes(e.state)?'/result':'')}>
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium group-hover:text-primary">{e.title}</p>
        <p className="mt-1 text-xs text-muted-foreground">{formatDateTime(e.start_at)} · {e.duration} <UiLabel>分钟</UiLabel></p>
      </div>
      <span className="shrink-0 text-primary">{examStates[e.state]}</span><ChevronRight size={15}/>
    </Link></li>)}
  </ul>;
}
