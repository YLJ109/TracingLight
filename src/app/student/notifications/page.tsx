'use client';

import { formatLocaleDate } from '@/lib/date';

import { Label as UiLabel, useUiText, useLocale } from '@/i18n/locale';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCheck, Pin } from 'lucide-react';
import { useAnnouncements, useNotifications } from '@/lib/notification-store';
import { NotificationList } from '@/components/notification-list';
import { Toolbar, SearchField, Pager } from '@/components/ui/workspace';
import { AsyncState } from '@/components/ui/async-state';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export default function StudentNotifications() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = params.get('tab') === 'announcement' ? 'announcement' : 'notification';
  return <MessageCenter key={tab + params.get('aid')} tab={tab} highlightId={Number(params.get('aid'))}
    onTab={next => router.replace('/student/notifications?tab=' + next, { scroll: false })} />;
}

function MessageCenter({ tab, highlightId, onTab }: {
  tab: string;
  highlightId: number;
  onTab: (tab: string) => void;
}) {
  const uiText=useUiText();
  const [query, setQuery] = useState('');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const { result, error, refresh, openNotice, busy, markAllRead } = useNotifications(page, keyword);
  const unread = result?.unread ?? 0;
  useEffect(() => {
    if (tab !== 'notification') return;
    const timer = setTimeout(() => { setKeyword(query.trim()); setPage(1); }, 220);
    return () => clearTimeout(timer);
  }, [tab, query]);

  return (
    <div className="space-y-4">
      <Toolbar>
        {([['notification','通知'],['announcement','公告']] as const).map(([key, label]) =>
          <Button key={key} variant={tab === key ? 'secondary' : 'ghost'} aria-pressed={tab === key}
            className="px-3" onClick={() => onTab(key)}>
            <UiLabel>{label}</UiLabel>{key === 'notification' && unread > 0 ? ' · ' + unread : ''}
          </Button>)}
        <SearchField className="order-last w-full sm:order-none sm:w-64" value={query} maxLength={100}
          onChange={event => setQuery(event.target.value)} placeholder={uiText(tab === 'notification' ? '搜索通知' : '搜索公告或教师')} />
        {tab === 'notification' && unread > 0 && (
          <Button variant="ghost" disabled={busy} onClick={markAllRead} className="ml-auto text-primary">
            <CheckCheck /><UiLabel>全部已读</UiLabel>
          </Button>
        )}
      </Toolbar>
      {tab === 'announcement' ? <Announcements query={query} highlightId={highlightId} />
        : error ? <AsyncState state="error" error={uiText("通知加载失败")} onRetry={refresh} />
        : !result || keyword !== query.trim() ? <AsyncState state="loading" />
        : <div className="overflow-hidden rounded-xl border bg-card">
          <NotificationList items={result.data} busy={busy} onOpen={openNotice} filtered={!!keyword} />
          {result.total > 12 && <div className="border-t p-3">
            <Pager total={result.total} size={12} page={result.page} onChange={setPage} />
          </div>}
        </div>}
    </div>
  );
}

function Announcements({ query, highlightId }: { query: string; highlightId: number }) {
  const { locale, ui: uiText } = useLocale();
  const { result, error, refresh } = useAnnouncements();
  useEffect(() => {
    if (result && highlightId && !query) {
      document.getElementById('announcement-' + highlightId)?.scrollIntoView({ block: 'center' });
    }
  }, [highlightId, result, query]);
  if (error) return <AsyncState state="error" error={uiText("公告加载失败")} onRetry={refresh} />;
  if (!result) return <AsyncState state="loading" />;
  const keyword = query.trim().toLowerCase();
  const bulletins = result.data.filter(a => [a.title,a.content,a.teacher_name].join(' ').toLowerCase().includes(keyword));
  if (!bulletins.length) return <AsyncState state="empty" emptyTitle={keyword ? '没有匹配的公告' : '暂无公告'} />;
  return (
    <div className="space-y-3">
      {bulletins.map((a) => (
        <div
          key={a.id} id={'announcement-'+a.id}
          className={`rounded-xl border bg-card [overflow-wrap:anywhere] ${a.id === highlightId ? 'ring-2 ring-primary' : 'border-border'}`}
        >
          <div className="p-4">
            <div className="flex items-start justify-between gap-3 mb-2">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                {!!a.is_pinned && <Pin className="w-3.5 h-3.5 text-amber-500" />}
                {a.title}
              </h3>
              <span className="text-xs text-muted-foreground shrink-0">{formatLocaleDate(a.created_at, locale)}</span>
            </div>
            <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">{a.content}</p>
            <div className="flex items-center gap-2 mt-3">
              <Badge variant="secondary" className="text-xs">{a.teacher_name}</Badge>
              {!!a.is_pinned && <Badge className="text-xs bg-amber-50 text-amber-700"><UiLabel>置顶</UiLabel></Badge>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
