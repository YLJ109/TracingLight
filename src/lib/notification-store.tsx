'use client';

import { localMessage } from '@/i18n/locale';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { apiFetch } from './api-fetch';

export interface Notice {
  id: number;
  type: string;
  title: string | null;
  message: string | null;
  time: string | null;
  read: boolean;
  link: string | null;
}

interface Announcement {
  id: number;
  title: string;
  content: string;
  teacher_name: string;
  is_pinned: boolean | null;
  created_at: string | null;
}

interface List<T> {
  success: boolean;
  viewerId: number;
  data: T[];
}

interface Inbox extends List<Notice> {
  total: number;
  unread: number;
  page: number;
}

interface NotificationContext {
  viewerId: number;
  unread: number;
  setUnread: (count:number)=>void;
  version: number;
  busy: boolean;
  markRead: (id?: number) => Promise<boolean>;
}

const Context = createContext<NotificationContext | null>(null);

export function NotificationProvider({ children, viewerId }: { children: ReactNode; viewerId: number }) {
  const [unread, setUnread] = useState(0);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  async function markRead(id?: number) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    try {
      const response = await apiFetch('/api/notifications', {
        method: 'POST',
        body: JSON.stringify(id === undefined ? { all: true, viewerId } : { id, viewerId }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok || !(await response.json()).success) throw new Error();
      // 顶栏和完整列表各自保留筛选及页码，仅在服务端确认后同步刷新。
      setVersion(value => value + 1);
      return true;
    } catch {
      toast.error(localMessage('未能确认已读状态，请重试'));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <Context.Provider value={{ viewerId, unread, setUnread, version, busy, markRead }}>{children}</Context.Provider>;
}

function useAccount() {
  const context = useContext(Context);
  if (!context) throw new Error('消息中心需要登录');
  return context;
}

function useAccountList<T extends List<unknown>>(url: string, viewerId: number) {
  const { data, error, refresh } = useWorkspaceData<T>(url);
  const invalid = data && (!data.success || !Array.isArray(data.data) || data.viewerId !== viewerId);
  return {
    result: error || invalid ? undefined : data,
    error: invalid ? '账号或数据已变化，请刷新页面' : error,
    refresh,
  };
}

// 顶栏和消息页已有当前账号的通知总数，底栏直接订阅，避免增加轮询。
export function useUnreadCount() {
  return useAccount().unread;
}

export function useAnnouncements() {
  const { viewerId } = useAccount();
  return useAccountList<List<Announcement>>('/api/student/announcements', viewerId);
}

export function useNotifications(page = 1, query = '') {
  const { viewerId, setUnread, version, busy, markRead } = useAccount();
  const router = useRouter();
  const params = new URLSearchParams({ page: String(page), pageSize: '12', q: query.trim(), v: String(version) });
  const inbox = useAccountList<Inbox>('/api/notifications?' + params, viewerId);

  const count = inbox.result?.unread;
  useEffect(() => {
    if (count !== undefined) setUnread(count);
    else if (inbox.error) setUnread(0);
  }, [count, inbox.error, setUnread]);

  async function openNotice(notice: Notice) {
    if (!notice.read && !(await markRead(notice.id))) return false;
    if (notice.link && /^\/(?![/\\])/.test(notice.link)) {
      const target = new URL(notice.link, window.location.origin);
      if (target.origin === window.location.origin) {
        router.push(notice.link);
        return true;
      }
    }
    return false;
  }

  return { ...inbox, busy, openNotice, markAllRead: () => markRead() };
}
