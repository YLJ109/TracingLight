import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { StudyBanner } from './study-banner';
import { materialProgress, type StudyMaterial } from './recent-materials';

const shortcuts = [
  ['work','我的作业','/student/assignments'],
  ['errors','错题本','/student/errors'],
  ['folder','学习资料','#materials'],
  ['exam','我的考试','/student/exams'],
] as const;

interface Props {
  materials:StudyMaterial[];
  openMaterial:(item:StudyMaterial)=>void;
  error:string;
  retry:()=>void;
  loading:boolean;
  scoped:boolean;
}

export function StudyStart({materials,openMaterial,error,retry,loading,scoped}:Props) {
  const uiText=useUiText();
  const {total,completed,percent,next}=materialProgress(materials);
  const action=total===completed?'复习资料':(completed || next?.behavior) ? '继续学习' : '开始学习';
  const button='h-[clamp(2.75rem,10cqw,3.25rem)] w-full gap-1.5 rounded-full bg-[#006c5d] px-1 text-[clamp(0.875rem,3.9cqw,1.125rem)] font-semibold text-white shadow-sm hover:bg-[#00574b] active:bg-[#00483f]';
  return <div className="@container mx-auto w-full max-w-[620px]">
    <StudyBanner>
      <section aria-label={uiText("学习进度")} className="flex w-[40%] min-w-0 flex-col gap-[1.45cqw] text-[#003f37]">
        <h1 className="text-[clamp(1.125rem,6cqw,2rem)] font-bold leading-tight tracking-tight"><UiLabel>今日学习</UiLabel></h1>
        {error ? <div role="alert" id="materials" className="space-y-2 text-sm">
          <p><UiLabel>材料加载失败</UiLabel></p>
          <Button className={button} onClick={retry}><UiLabel>重试</UiLabel></Button>
        </div> : loading ?
          <p role="status" className="py-2 text-sm"><UiLabel>正在加载材料…</UiLabel></p> :
          percent===null ? <>
            <p className="py-1 text-sm"><UiLabel>暂无学习资料</UiLabel></p>
            <Button asChild className={button}><Link href="/student/courses"><UiLabel>我的课程</UiLabel><ArrowRight/></Link></Button>
          </> : <>
            <div dir="ltr" className="flex items-baseline text-[clamp(2.25rem,14cqw,4.75rem)] font-extrabold leading-[0.94] tracking-[-0.05em] tabular-nums">
              {percent}<span className="ml-0.5 text-[0.64em]">%</span>
            </div>
            <div role="progressbar" aria-label={uiText("学习材料完成率")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={uiText(`已完成 ${completed} 份，共 ${total} 份`)}
              className="h-[clamp(0.5rem,2.4cqw,0.875rem)] overflow-hidden rounded-full bg-[#95e9d3]/80">
              <div className="h-full rounded-full bg-[#008776]" style={{width:percent+'%'}}/>
            </div>
            <p className="text-[clamp(0.6875rem,3.1cqw,0.875rem)] font-medium leading-tight tabular-nums">
              <UiLabel>{scoped?'本课材料':'学习材料'}</UiLabel> {completed}/{total}
            </p>
            <Button className={button} title={next.title} onClick={()=>openMaterial(next)}>
              <UiLabel>{action}</UiLabel><ArrowRight className="size-[1.1em]"/>
            </Button>
          </>}
      </section>
    </StudyBanner>
    <nav aria-label={uiText("学习快捷入口")} className="mt-3 grid grid-cols-4 sm:mt-5">
      {shortcuts.map(([icon,label,href])=>
        <Link key={icon} href={href} className="group flex min-w-0 flex-col items-center gap-1 rounded-2xl py-1 text-[clamp(0.8125rem,3.65cqw,1rem)] font-semibold text-foreground transition-colors hover:text-primary focus-visible:outline-primary sm:gap-2">
          <FeatureIcon name={icon} className="size-[clamp(3.125rem,16cqw,4.25rem)] motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5"/>
          <UiLabel>{label}</UiLabel>
        </Link>)}
    </nav>
  </div>;
}
