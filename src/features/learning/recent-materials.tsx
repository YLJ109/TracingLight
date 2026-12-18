import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { CourseCover } from '@/features/courses/course-cover';
import type { MaterialReadable } from './material-library';

export type StudyMaterial = MaterialReadable & {behavior?:{last_watched_at?:string|null}|null};

export function materialProgress(materials:StudyMaterial[]) {
  const unique=[...new Map(materials.map(m=>[m.id,m])).values()];
  const unfinished=unique.filter(m=>!m.behavior?.is_completed);
  const total=unique.length;
  const completed=total-unfinished.length;
  const percent=!total ? null : completed===total ? 100 : Math.min(99,Math.round(completed/total*100));
  const candidates=unfinished.length ? unfinished : unique;
  const lastVisit=(m:StudyMaterial)=>Date.parse(m.behavior?.last_watched_at ?? '') || 0;
  const next=candidates.sort((a,b)=>lastVisit(b)-lastVisit(a))[0];
  return {total,completed,percent,next};
}

export function recentMaterials(materials:StudyMaterial[]) {
  const seen=new Set<number>();
  const visits=materials.map(material=>({
    material, time:Date.parse(material.behavior?.last_watched_at ?? ''),
  })).filter(row=>Number.isFinite(row.time)).sort((a,b)=>b.time-a.time);
  const choices=visits.length ? visits.map(row=>row.material) : materials;
  const items=choices.filter(m=>{
    if (seen.has(m.course_id)) return false;
    seen.add(m.course_id);
    return true;
  }).slice(0,3);
  return {items,hasHistory:visits.length>0};
}

export function RecentMaterials({materials,openMaterial}:{
  materials:StudyMaterial[];
  openMaterial:(item:StudyMaterial)=>void;
}) {
  const {items,hasHistory}=recentMaterials(materials);
  const uiText=useUiText();
  const heading=uiText(hasHistory?'最近学习':'课程资料');
  return <section aria-label={heading} className="min-w-0">
    <header className="flex min-h-11 items-center justify-between gap-2 px-1">
      <h2 className="text-lg font-bold tracking-tight">{heading}</h2>
      {items.length>0 && <a className="flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-primary" href="#materials"><UiLabel>学习材料</UiLabel><ChevronRight className="size-3.5"/></a>}
    </header>
    {!items.length ? <Link className="flex min-h-16 items-center justify-between gap-2 px-4 text-sm hover:bg-muted" href="/student/courses">
      <UiLabel>查看我的课程</UiLabel><ChevronRight className="size-4"/>
    </Link> : <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/40 bg-card shadow-[0_4px_18px_rgb(24_66_70/0.06)]">
      {items.map(m=><li key={m.id}>
        <button className="group flex min-h-16 w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-offset-[-2px] sm:px-4"
          type="button" onClick={()=>openMaterial(m)}>
          <CourseCover id={m.course_id} name={m.course_name} className="w-16 shrink-0 rounded-lg sm:w-20"/>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium" title={m.course_name}>{m.course_name}</span>
            <span className="mt-1 block truncate text-xs text-muted-foreground" title={m.title}>{m.title}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
            <UiLabel>{m.behavior?.is_completed?'复习':hasHistory?'继续学习':'开始学习'}</UiLabel><ChevronRight className="size-4"/>
          </span>
        </button>
      </li>)}
    </ul>}
  </section>;
}
