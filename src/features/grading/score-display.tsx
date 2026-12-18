import { Label as UiLabel } from '@/i18n/locale';
import { ChevronDown } from 'lucide-react';

const dimensions = [
  ['knowledge_accuracy','知识点准确性'],
  ['logic_completeness','逻辑完整性'],
  ['expression_clarity','表达条理性'],
  ['expansion','拓展加分'],
];

export function formatScore(score:number) {
  return String(Number(score.toFixed(2)));
}

export function scoreStatus(score:number, full:number) {
  if (score >= full) return {label:'满分',text:'text-primary',tile:'bg-accent text-primary'};
  if (score === 0) return {label:'零分',text:'text-error',tile:'bg-error/10 text-error'};
  return {label:'部分得分',text:'text-warning',tile:'bg-warning/10 text-warning'};
}

export function ScoreDimensions({scores}:{scores?:Record<string,number>|null}) {
  if (!scores) return null;
  const items=dimensions.filter(([key])=>Number.isFinite(scores[key]) && scores[key]>=0);
  if (!items.length) return null;
  return <details className="group mt-3 rounded-lg border bg-card">
    <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-medium">
      <UiLabel>评分细则</UiLabel><ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180"/>
    </summary>
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-2 border-t p-3">
      {items.map(([key,label])=><div key={key}>
        <dt className="text-xs text-muted-foreground"><UiLabel>{label}</UiLabel></dt>
        <dd className="mt-1 font-semibold tabular-nums">{formatScore(scores[key])}<span className="text-xs font-normal text-muted-foreground"> / 100</span></dd>
      </div>)}
    </dl>
  </details>;
}
