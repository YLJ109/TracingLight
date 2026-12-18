'use client';

import { formatLocaleDate } from '@/lib/date';

import { Label as UiLabel, useUiText, useLocale } from '@/i18n/locale';
import { useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, Pin } from 'lucide-react';
import { useAnnouncements, useNotifications } from '@/lib/notification-store';
import { HeaderPanel } from '@/components/layout/header-panel';
import { NotificationList } from '@/components/notification-list';
import { AsyncState } from '@/components/ui/async-state';
import { Button } from '@/components/ui/button';
import { Pager } from '@/components/ui/workspace';

export function NotificationBell({ role }: { role: 'student' | 'teacher' | 'admin' | 'assistant' }) {
  const uiText=useUiText();
  const student = role === 'student';
  const [open, setOpen] = useState(false);
  const [announcements, setAnnouncements] = useState(false);
  const [page, setPage] = useState(1);
  const { result, error, refresh, busy, markAllRead, openNotice } = useNotifications(page);
  const unread = result?.unread ?? 0;
  const close = () => setOpen(false);

  function changeOpen(next: boolean) {
    if (next) {
      setAnnouncements(false);
      setPage(1);
      if (page === 1) void refresh();
    }
    setOpen(next);
  }

  return (
    <HeaderPanel title={uiText("消息中心")} open={open} onOpenChange={changeOpen}
      trigger={<>
        <Bell />
        {unread > 0 && <span className="absolute right-0 top-0 min-w-4 rounded-full bg-destructive px-1 text-[11px] font-semibold leading-4 text-white">
          {unread > 99 ? '99+' : unread}
        </span>}
      </>}
      action={!announcements && unread > 0 &&
        <Button variant="ghost" disabled={busy} onClick={markAllRead} className="text-primary">
          <CheckCheck /><UiLabel>全部已读</UiLabel>
        </Button>}>
      {student && <div className="flex shrink-0 gap-1 border-b px-3 py-1.5">
        <Button variant={announcements ? 'ghost' : 'secondary'} aria-pressed={!announcements}
          className="flex-1" onClick={() => setAnnouncements(false)}><UiLabel>通知</UiLabel>{unread > 0 && ' · ' + unread}</Button>
        <Button variant={announcements ? 'secondary' : 'ghost'} aria-pressed={announcements}
          className="flex-1" onClick={() => setAnnouncements(true)}><UiLabel>公告</UiLabel></Button>
      </div>}
      <div key={announcements ? 'announcements' : page}
        className="min-h-0 max-h-[26rem] overflow-y-auto overscroll-contain">
        {announcements ? <AnnouncementPreview onClose={close} />
          : error ? <AsyncState minHeight="min-h-48" state="error" error={uiText("通知加载失败")} onRetry={refresh} />
          : !result ? <AsyncState minHeight="min-h-36" state="loading" />
          : <NotificationList items={result.data} busy={busy} onOpen={async notice => {
            if (await openNotice(notice)) close();
          }} />}
      </div>
      {student ? <Link className="grid min-h-11 shrink-0 place-items-center border-t text-sm font-medium text-primary hover:bg-muted"
        href={'/student/notifications' + (announcements ? '?tab=announcement' : '')} onClick={close}>
        <UiLabel>查看全部</UiLabel><UiLabel>{announcements ? '公告' : '通知'}</UiLabel>
      </Link> : result && result.total > 12 && <div className="shrink-0 border-t p-3">
        <Pager total={result.total} size={12} page={result.page} onChange={setPage} />
      </div>}
    </HeaderPanel>
  );
}

function AnnouncementPreview({ onClose }: { onClose: () => void }) {
  const { locale, ui: uiText } = useLocale();
  const { result, error, refresh } = useAnnouncements();
  if (error) return <AsyncState minHeight="min-h-48" state="error" error={uiText("公告加载失败")} onRetry={refresh} />;
  if (!result) return <AsyncState minHeight="min-h-36" state="loading" />;
  if (!result.data.length) return <AsyncState minHeight="min-h-36" state="empty" emptyTitle="暂无公告" />;
  return <div className="divide-y">
    {result.data.slice(0, 8).map(item => (
      <Link key={item.id} href={'/student/notifications?tab=announcement&aid=' + item.id} onClick={onClose}
        className="block space-y-1 px-4 py-3 text-sm hover:bg-muted focus-visible:outline-offset-[-2px]">
        <div className="flex items-center gap-2 font-medium">
          {!!item.is_pinned && <Pin className="size-4 shrink-0 text-primary" />}
          <span className="truncate">{item.title}</span>
        </div>
        <p className="line-clamp-2 text-muted-foreground [overflow-wrap:anywhere]">{item.content}</p>
        <div className="flex justify-between gap-2 text-xs text-muted-foreground">
          <span className="truncate">{item.teacher_name}</span>
          <span className="shrink-0">{formatLocaleDate(item.created_at, locale)}</span>
        </div>
      </Link>
    ))}
  </div>;
}
