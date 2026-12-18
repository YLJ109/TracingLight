'use client';

import { Label as UiLabel } from '@/i18n/locale';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

interface HeaderPanelProps {
  title: string;
  trigger: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  action?: ReactNode;
  children: ReactNode;
}

export function HeaderPanel({ title, trigger, open, onOpenChange, action, children }: HeaderPanelProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={title} title={title}
          className="relative size-11 text-foreground md:size-10 [&_svg]:size-5">
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} overlayClassName="bg-slate-950/20"
        className="left-auto right-3 top-16 flex max-h-[calc(100dvh-5rem)] w-[23rem] max-w-[calc(100vw-1.5rem)] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-xl bg-card p-0 sm:max-w-[calc(100vw-1.5rem)] md:right-5">
        <div className="flex min-h-14 shrink-0 items-center justify-between border-b pl-4 pr-14">
          <DialogTitle className="text-base"><UiLabel>{title}</UiLabel></DialogTitle>
          {action}
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}
