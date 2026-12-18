'use client';

import { formatLocaleDate } from '@/lib/date';

import { Label as UiLabel, useLocale } from '@/i18n/locale';
import { Bell, BookOpen, Award, Megaphone, ClipboardCheck } from 'lucide-react';
import { type Notice } from '@/lib/notification-store';
import { AsyncState } from '@/components/ui/async-state';

const TYPE_META: Record<string, { icon: typeof Bell; label: string; className: string }> = {
  assignment: { icon: BookOpen, label: '作业', className: 'bg-blue-50 text-blue-600' },
  exam: { icon: ClipboardCheck, label: '考试', className: 'bg-amber-50 text-amber-700' },
  grade: { icon: Award, label: '成绩', className: 'bg-emerald-50 text-emerald-600' },
  system: { icon: Megaphone, label: '系统', className: 'bg-primary/10 text-primary' },
};

export function NotificationList({ items, busy, onOpen, filtered }: {
  items: Notice[];
  busy: boolean;
  onOpen: (notice: Notice) => void;
  filtered?: boolean;
}) {
  const { locale } = useLocale();
  if (!items.length) return <AsyncState state="empty" minHeight="min-h-36"
    emptyTitle={filtered ? '没有匹配的通知' : '暂无通知'} />;
  return <div className="divide-y">
    {items.map((n) => {
      const meta = TYPE_META[n.type] || TYPE_META.system;
      const Icon = meta.icon;
      return (
        <button
          key={n.id}
          disabled={busy} onClick={() => onOpen(n)}
          className={`flex w-full items-start gap-3 px-4 py-3 text-left focus-visible:outline-offset-[-2px] transition-colors hover:bg-muted ${!n.read?'bg-primary/5':''}`}
        >
          <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${meta.className}`}>
            <Icon className="w-[18px] h-[18px]" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="flex items-center gap-2">
              <span className="text-sm font-medium text-foreground [overflow-wrap:anywhere]"><UiLabel>{n.title || '通知'}</UiLabel></span>
              {!n.read && <span className="size-2 rounded-full bg-primary shrink-0"><span className="sr-only"><UiLabel>未读</UiLabel></span></span>}
            </span>
            {!!n.message && <span className="block text-sm text-muted-foreground mt-0.5 [overflow-wrap:anywhere]">{n.message}</span>}
            <span className="flex items-center gap-2 mt-1.5 text-xs text-muted-foreground">
              <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground"><UiLabel>{meta.label}</UiLabel></span>
              <span>{formatLocaleDate(n.time, locale, true)}</span>
            </span>
          </span>
        </button>
      );
    })}
  </div>;
}
