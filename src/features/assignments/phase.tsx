import { Label as UiLabel } from '@/i18n/locale';
import { Badge } from '@/components/ui/badge';
import type { assignmentPhase } from '@/lib/assignment-stats';

export interface AssignmentTiming {
  phase: ReturnType<typeof assignmentPhase>;
  allow_resubmit?: boolean | null;
}

export const phaseLabels = {
  published:'进行中',scheduled:'未开始',closed:'已结束',reopened:'补交中',draft:'草稿',
};

export function displayPhase(work:AssignmentTiming) {
  return work.phase==='closed' && work.allow_resubmit ? 'reopened' : work.phase;
}

export function PhaseBadge({work}:{work:AssignmentTiming}) {
  const phase = displayPhase(work);
  const active = phase==='published' || phase==='reopened';
  return <Badge variant="secondary" className={active?'bg-primary/10 text-primary':'bg-muted text-muted-foreground'}>
    <UiLabel>{phaseLabels[phase]}</UiLabel>
  </Badge>;
}
