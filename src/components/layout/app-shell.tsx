'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { createContext, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import type { ComponentType } from 'react';
import { NavigationRail, RailAccount } from './navigation-rail';
import { Dialog, DialogContent, DialogTitle, DialogTrigger, DialogClose } from '@/components/ui/dialog';
import { ChevronRight, LogOut, User, Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorBoundary } from '@/components/error-boundary';
import { LearningGreeting } from './learning-greeting';
import MobileTabBar from './mobile-tab-bar';

export interface AppShellNavItem {
  href: string;
  label: string;
  short:string;
  icon:ComponentType<{className?:string}>;
  ai?:boolean;
  badge?: number; // 数字角标（未读数等）
  /** 分组标题：仅当该项与前一项分组不同时渲染一次，用于把导航按学习/工作闭环分区 */
  group?: string;
}

/** 允许子页显式声明"当前应高亮哪个菜单"，解决跨界入口（如从错题本进知识图谱）的默认不匹配问题 */
interface ActiveNavCtx {
  href: string | null;
  setHref: (h: string | null) => void;
}
const ActiveNavContext = createContext<ActiveNavCtx>({ href: null, setHref: () => {} });

export function useActiveNav() {
  return useContext(ActiveNavContext);
}

/** 挂载时把高亮指向指定菜单项(通过其 href)，卸载或传 null 时恢复为路径自动匹配 */
export function SetActiveNav({ href }: { href: string | null }) {
  const { setHref } = useActiveNav();
  useEffect(() => {
    setHref(href || null);
    return () => setHref(null);
  }, [href, setHref]);
  return null;
}

interface AppShellProps {
  /** 端侧标识：决定右侧行动区与移动端底栏 */
  role: 'student' | 'teacher' | 'admin' | 'assistant';
  /** 侧栏品牌副标题 */
  tagline: string;
  /** 顶级面包屑名称与地址 */
  rootLabel: string;
  rootHref: string;
  navItems: AppShellNavItem[];
  /** 顶栏右侧自定义区域（护眼/铃铛/班级等） */
  topRight?: React.ReactNode;
  /** 当前用户头像首字 */
  avatarChar: string;
  /** 当前用户头像图片地址（有值时优先显示图片） */
  avatarUrl?: string;
  userName: string;
  userMeta?: React.ReactNode;
  onLogout: () => void;
  /** 个人中心地址：点击侧栏用户卡片 / 移动端头像跳转 */
  profileHref?: string;
  children: React.ReactNode;
}

export default function AppShell({
  role,
  tagline,
  rootLabel,
  rootHref,
  navItems,
  topRight,
  avatarChar,
  avatarUrl,
  userName,
  userMeta,
  onLogout,
  profileHref,
  children,
}: AppShellProps) {
  const uiText=useUiText();
  const pathname = usePathname();

  // 精确匹配 + 前缀匹配（详情子页仍高亮所属菜单）。
  // 排除根入口（如 /admin /student /teacher）：避免它对所有子路由前缀误命中导致双高亮。
  const match = (href: string) =>
    pathname === href || (href !== rootHref && pathname.startsWith(href + '/'));
  // 优先采用子页声明的归属菜单，否则按路径自动匹配
  const [navOverride, setNavOverride] = useState<string | null>(null);
  const [compactRail, setCompactRail] = useState(false);
  const autoHref = navItems.find((n) => match(n.href))?.href ?? null;
  const activeHref =
    navOverride && navItems.some((n) => n.href === navOverride) ? navOverride : autoHref;
  const currentLabel = pathname===profileHref ? '个人中心' : pathname.endsWith('/notifications') ? '消息中心'
    : navItems.find((n) => n.href === activeHref)?.label || rootLabel;
  // 当前账号入口
  const isProfileActive = !!profileHref && pathname === profileHref;

  const chat = pathname === '/student/assistant';
  const home = pathname === '/student/learn' && profileHref;
  return (
    <ActiveNavContext.Provider value={{ href: navOverride, setHref: setNavOverride }}>
    <div className="app-shell flex h-dvh overflow-hidden">
      <NavigationRail items={navItems} active={activeHref} home={rootHref} label={uiText(rootLabel)} tagline={uiText(tagline)}
        onCompactChange={setCompactRail}
        account={<RailAccount href={profileHref} active={isProfileActive} name={userName} avatar={avatarUrl}
          initial={avatarChar} label={uiText(rootLabel)} meta={userMeta} logout={onLogout}/>}
      />

      {/* ─── 主区域 ─── */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* 工作区顶栏 */}
        <header className={cn(chat && "max-md:hidden", home ? "h-[76px] md:h-20 md:pt-3" : "h-14 md:h-16", "relative z-40 flex items-center justify-between pl-3 pr-1 sm:px-4 md:pl-3 md:pr-6 xl:pl-4 xl:pr-8 shrink-0")}>
          {home ? <LearningGreeting href={home} name={userName} avatar={avatarUrl}/> :
          <div className="flex items-center gap-1.5 text-sm text-muted-foreground min-w-0">
            <Link href={rootHref} className="hidden min-[360px]:block hover:text-foreground transition-colors shrink-0">
              <UiLabel>{rootLabel}</UiLabel>
            </Link>
            <ChevronRight className="hidden min-[360px]:block size-3 shrink-0" />
            <span className="text-foreground text-base md:text-lg font-semibold truncate"><UiLabel>{currentLabel}</UiLabel></span>
          </div>}
          <div className="flex shrink-0 items-center md:gap-2">
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="ghost" size="icon" className={cn("size-11",!compactRail && "md:hidden")} aria-label={uiText(rootLabel+'导航')}><Menu className="size-5"/></Button>
              </DialogTrigger>
              <DialogContent aria-describedby={undefined} className="max-h-[85dvh] overflow-y-auto">
                <DialogTitle><UiLabel>{rootLabel}</UiLabel><UiLabel>导航</UiLabel></DialogTitle>
                <nav className="grid grid-cols-2 gap-2">
                  {navItems.filter(item=>!item.ai).map(({href,icon:Icon,label})=><DialogClose key={href} asChild>
                    <Link href={href} aria-current={href===activeHref?'page':undefined}
                      className="flex items-center gap-2 rounded-lg border px-2 py-3 text-sm aria-[current=page]:bg-accent">
                      <Icon className="size-6"/><UiLabel>{label}</UiLabel>
                    </Link>
                  </DialogClose>)}
                </nav>
                {navItems.filter(item=>item.ai).map(({href,icon:Icon,label})=><DialogClose key={href} asChild>
                  <Link href={href} aria-current={href===activeHref?'page':undefined}
                    className="flex min-h-11 items-center justify-center gap-2 rounded-xl border text-sm font-medium text-primary">
                    <Icon className="size-6"/><UiLabel>{label}</UiLabel>
                  </Link>
                </DialogClose>)}
                {compactRail && profileHref && <DialogClose asChild>
                  <Link href={profileHref} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border text-sm font-medium">
                    <User className="size-4"/><UiLabel>个人中心</UiLabel>
                  </Link>
                </DialogClose>}
                <Button variant="outline" onClick={onLogout}><LogOut/><UiLabel>退出登录</UiLabel></Button>
              </DialogContent>
            </Dialog>
            {role !== 'student' && profileHref && (
              <Link
                href={profileHref}
                className="md:hidden size-11 rounded-lg hover:bg-accent flex items-center justify-center text-slate-500 transition-colors"
                title={uiText("个人中心")}
              >
                <User className="w-[18px] h-[18px]" />
              </Link>
            )}
            {topRight}
          </div>
        </header>

        <div className={cn("page-surface min-w-0 flex-1 min-h-0 overflow-y-auto md:py-5 md:pl-3 md:pr-6 xl:pl-4 xl:pr-8 xl:py-6",
          chat ? "max-md:overflow-hidden" : "max-md:p-3 max-md:pb-[calc(6rem+env(safe-area-inset-bottom,0px))]")}>
          <ErrorBoundary>{children}</ErrorBoundary>
        </div>
      </main>

      {/* 移动端底栏（三端通用；admin 之前缺失导致移动端零导航） */}
      {!chat && <MobileTabBar role={role} />}
    </div>
    </ActiveNavContext.Provider>
  );
}
