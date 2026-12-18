'use client';

import { localMessage, useUiText } from '@/i18n/locale';
import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { NotificationProvider } from '@/lib/notification-store';
import { AUTH_KEY, getCurrentUser, signOut, setUserAvatar, USER_UPDATED_EVENT_NAME, type CurrentUser } from '@/lib/auth-helper';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import AppShell, { type AppShellNavItem } from './app-shell';
import { EyeCareToggle } from '@/components/eye-care-toggle';
import { NotificationBell } from '@/components/notification-bell';
import { AsyncState } from '@/components/ui/async-state';

const roles = {
  student: ['学生端','智慧学习空间','学生'],
  teacher: ['教师端','教学管理中心','教师'],
  assistant: ['助教端','课程协助','助教'],
  admin: ['管理端','平台运营中心','管理员'],
} as const;

export function RoleWorkspace({role,items,children}:{
  role:keyof typeof roles; items:AppShellNavItem[]; children:ReactNode;
}) {
  const uiText=useUiText();
  const router=useRouter();
  const pathname=usePathname();
  const [account,setAccount]=useState<CurrentUser|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    const sync=async (initial=false)=>{
      const user=await getCurrentUser();
      if (controller.signal.aborted) return;
      if (!user || user.role!==role) { router.replace('/'); return; }
      setAccount(user);
      if (!initial || user.avatar_url) return;
      try {
        const response=await apiFetch('/api/account',{signal:controller.signal});
        if (response.status===401) { router.replace('/'); return; }
        if (!response.ok) return;
        const {data}=await response.json();
        const latest=await getCurrentUser();
        if (!controller.signal.aborted && latest?.id===user.id && !latest.avatar_url &&
          data?.user?.id===user.id && data.user.avatar_url) setUserAvatar(data.user.avatar_url);
      } catch (err) {
        if (!controller.signal.aborted) console.warn('头像加载失败',err);
      }
    };
    const onUpdate=()=>void sync();
    window.addEventListener(USER_UPDATED_EVENT_NAME,onUpdate);
    // 另一标签页换号后，丢弃本页的内存状态及旧请求。
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage || (event.key !== AUTH_KEY && event.key !== null)) return;
      try {
        const previous = JSON.parse(event.oldValue || 'null');
        const current = JSON.parse(event.newValue || 'null');
        if (current?.id && previous?.id === current.id && previous.role === current.role) return;
      } catch {
        // 损坏的账号信息也需重新校验。
      }
      window.location.replace('/');
    };
    window.addEventListener('storage', onStorage);
    void sync(true);
    return ()=>{
      controller.abort();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(USER_UPDATED_EVENT_NAME,onUpdate);
    };
  },[role,router]);

  if (!account) return <AsyncState state="loading" label={uiText("正在进入工作区")}/>;
  // 考前检查和作答共用专注布局。列表和成绩页继续走普通学生工作区。
  if(role==='student' && /^\/student\/exams\/[^/]+(?:\/take)?\/?$/.test(pathname)){
    return <main className="min-h-dvh bg-muted/50">
      {pathname.replace(/\/$/,'').endsWith('/take')?children:
        <div className="page-surface mx-auto max-w-6xl p-3 sm:p-6">{children}</div>}
    </main>;
  }
  const [label,tagline,identity]=roles[role];
  const levels:Record<string,string>={top:'学霸层',medium:'勤奋中等层',weak:'提升层'};
  return <NotificationProvider key={account.id} viewerId={account.id}>
    <AppShell role={role} rootLabel={label} rootHref={role==='assistant'?'/ta':'/'+role} tagline={uiText(tagline)}
      navItems={items} userName={account.real_name} avatarUrl={account.avatar_url}
      avatarChar={(account.real_name||'·')[0]} onLogout={() => void signOut().catch(() => toast.error(localMessage('退出失败，请检查网络后重试')))}
      profileHref={role==='assistant'?'/ta/profile':'/'+role+'/profile'}
      userMeta={uiText(role==='student' ? levels[account.student_level??'']||identity : identity)}
      topRight={role==='admin'?<NotificationBell role={role}/>:<><EyeCareToggle/><NotificationBell role={role}/></>}>
      {children}
    </AppShell>
  </NotificationProvider>;
}
