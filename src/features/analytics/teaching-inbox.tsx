import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { Button } from '@/components/ui/button';
import type { TeachingTask } from '@/services/teaching-inbox';

export function TeachingInbox({ tasks }: { tasks:TeachingTask[] }) {
  const uiText=useUiText();
  if (!tasks.length) return null;
  const grading = tasks.filter(task => task.action === 'grade').length;
  return (
    <details open className="group text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-1 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <span className="text-lg font-bold md:text-xl"><UiLabel>教学待办</UiLabel></span>
        <span className="rounded-full bg-accent px-2.5 py-0.5 text-sm font-bold tabular-nums text-accent-foreground">{tasks.length}</span>
        <span className="ml-auto flex items-center gap-2 text-xs tabular-nums text-muted-foreground sm:gap-4 sm:text-sm">
          <span><UiLabel>待批改</UiLabel> <strong className="text-primary">{grading}</strong></span>
          <span><UiLabel>待公布</UiLabel> <strong className="text-foreground">{tasks.length - grading}</strong></span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"/>
      </summary>
      <ul aria-label={uiText("待处理作业")} className="mt-1 max-h-64 space-y-2.5 overflow-y-auto overscroll-contain pb-1 md:max-h-52">
        {tasks.map(task => {
          const path = '/teacher/assignments/' + task.id;
          const pending = task.action === 'grade';
          return (
            <li key={task.id} className="flex min-w-0 items-center gap-2 rounded-[18px] border border-primary/10 bg-card px-3 py-3 shadow-[0_3px_10px_rgba(20,97,88,0.045)] md:gap-4 md:px-5">
              <FeatureIcon name={pending?'work':task.action==='review'?'report':'check'} className="size-6 md:size-7"/>
              <div className="min-w-0 flex-1 space-y-1">
                <Link href={pending?path:path+'/grade?studentId='+task.studentId}
                  aria-label={uiText(task.title+' · '+(pending?'作业详情':task.action==='review'?'去复核':'查看答卷'))}
                  className="line-clamp-2 text-[15px] font-semibold leading-snug [overflow-wrap:anywhere] hover:text-primary md:text-base" title={task.title}>{task.title}</Link>
                <p className="flex flex-wrap items-center gap-x-2 text-xs leading-5 text-muted-foreground md:text-[13px]">
                  <span className="max-w-full truncate" title={task.course}>{task.course}</span>
                  <span className="max-w-full tabular-nums">{task.count} <UiLabel>份</UiLabel><UiLabel>{pending ? '待批改' : '已批改，待公布'}</UiLabel></span>
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button asChild size="sm" variant={pending ? 'secondary' : 'ghost'}
                  className={pending?'order-last h-11 rounded-full bg-accent px-3 font-semibold text-accent-foreground hover:bg-primary/15 md:h-10 md:px-5':'hidden rounded-full sm:inline-flex'}>
                  <Link href={path + '/grade?studentId=' + task.studentId}>
                    <UiLabel>{pending ? '去批改' : task.action === 'review' ? '去复核' : '查看答卷'}</UiLabel>
                  </Link>
                </Button>
                <Button asChild size="sm" variant={pending ? 'ghost' : 'secondary'}
                  className={pending?'hidden rounded-full sm:inline-flex':'h-11 rounded-full bg-accent px-3 font-semibold text-accent-foreground hover:bg-primary/15 md:h-10 md:px-5'}>
                  <Link href={path}><UiLabel>{pending ? '作业详情' : '核对并公布'}</UiLabel></Link>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
