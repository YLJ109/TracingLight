import type { ReactNode } from 'react';
import { FeatureIcon, type FeatureIconName } from '@/components/ui/feature-icon';

export function Panel({ title, icon, aside, children }: {
  title: string; icon?:FeatureIconName; aside?: ReactNode; children: ReactNode;
}) {
  return <section className="min-w-0 overflow-hidden rounded-xl border bg-card">
    <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b bg-primary/[0.035] px-4 py-3">
      <h2 className="flex items-center gap-2 font-semibold">
        {icon && <FeatureIcon name={icon} className="size-6"/>}{title}
      </h2>
      {aside && <div className="text-xs tabular-nums text-muted-foreground">{aside}</div>}
    </header>
    {children}
  </section>;
}
