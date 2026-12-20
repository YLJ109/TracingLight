'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { BookOpen, ChartNoAxesColumn, ClipboardList, FilePenLine, House, LayoutDashboard, MessageCircle, ScrollText, Settings, UserRound, UsersRound } from 'lucide-react';
import { useUnreadCount } from '@/lib/notification-store';
import { cn } from '@/lib/utils';

const aiForRole = {
  student: { href: '/student/assistant', label: 'AI 答疑' },
  teacher: { href: '/teacher/ai-generate', label: 'AI 出题' },
};

const tabsForRole = {
  student: [
    { href: '/student/learn', label: '首页', icon: House },
    { href: '/student/courses', label: '课程', icon: BookOpen },
    { href: '/student/notifications', label: '消息', icon: MessageCircle },
    { href: '/student/overview', label: '学情', icon: ChartNoAxesColumn },
    { href: '/student/profile', label: '我的', icon: UserRound },
  ],
  teacher: [
    { href: '/teacher/analytics', label: '总览', icon: ChartNoAxesColumn },
    { href: '/teacher/courses', label: '课程', icon: BookOpen },
    { href: '/teacher/assignments', label: '作业', icon: ClipboardList },
    { href: '/teacher/exams', label: '考试', icon: FilePenLine },
    { href: '/teacher/students', label: '学生', icon: UsersRound },
  ],
  admin: [
    { href: '/admin', label: '概览', icon: LayoutDashboard },
    { href: '/admin/users', label: '用户', icon: UsersRound },
    { href: '/admin/courses', label: '课程', icon: BookOpen },
    { href: '/admin/logs', label: '日志', icon: ScrollText },
    { href: '/admin/settings', label: '设置', icon: Settings },
  ],
  assistant: [{ href: '/ta', label: '协助课程', icon: BookOpen }],
};

export default function MobileTabBar({ role }: { role: keyof typeof tabsForRole }) {
  const uiText=useUiText();
  const pathname = usePathname();
  const ai = role==='student' || role==='teacher' ? aiForRole[role] : null;
  const unread = useUnreadCount();
  const surface = 'rounded-full bg-card shadow-[0_3px_18px_rgb(12_64_60/13%)] ring-1 ring-foreground/5';
  return (
    <nav aria-label={uiText("快捷导航")} className="relative w-full shrink-0 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-40 mx-auto flex max-w-lg items-center justify-center gap-2 px-2 min-[360px]:gap-3 min-[360px]:px-3 md:hidden">
      {ai && <Link href={ai.href} aria-label={uiText(ai.label)} aria-current={pathname===ai.href?'page':undefined}
        className={cn(surface,'relative size-[60px] shrink-0 p-1 text-primary active:scale-95 aria-[current=page]:ring-2 aria-[current=page]:ring-primary min-[360px]:size-16')}>
        <span className="relative block size-full overflow-hidden rounded-full bg-accent">
          <Image src="/study-banner.png" alt="" width={1774} height={887} sizes="168px"
            className="absolute -left-[167%] -top-[5%] h-auto w-[296%] max-w-none"/>
        </span>
        <span aria-hidden className="absolute inset-x-0 bottom-0 mx-auto w-8 rounded-full bg-card text-center text-xs font-bold leading-4">AI</span>
      </Link>}
      <div className={cn(surface,'flex h-[60px] min-w-0 items-stretch px-1 min-[360px]:h-16 min-[360px]:px-2',role==='assistant'?'w-36':'flex-1')}>
        {tabsForRole[role].map(({ href, label, icon: Icon }) => {
          const active = pathname === href || (href !== '/'+role && pathname.startsWith(href+'/'));
          const count = href==='/student/notifications' ? unread : 0;
          return (
            <Link key={href} href={href} aria-current={active ? 'page' : undefined}
              aria-label={count>0 ? uiText(label)+'，'+uiText(count+' 条未读') : uiText(label)}
              className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-xs font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-primary">
              <span className={cn('relative grid size-[30px] place-items-center rounded-full',active && 'bg-primary text-primary-foreground')}>
                <Icon aria-hidden className={active?'size-5':'size-[23px]'} strokeWidth={active?2.1:1.8}/>
                {count>0 && <span aria-hidden className="absolute -top-0.5 left-[60%] min-w-4 rounded-full bg-destructive px-1 text-center text-[10px] font-bold leading-4 text-white ring-1 ring-card">
                  {count>99?'99+':count}
                </span>}
              </span>
              <span><UiLabel>{label}</UiLabel></span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
