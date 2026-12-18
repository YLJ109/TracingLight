'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { LogOut, User } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AppShellNavItem } from './app-shell';
import styles from './navigation-rail.module.css';

type Props={items:AppShellNavItem[]; active:string|null; home:string; label:string; tagline:string; account:ReactNode; onCompactChange:(value:boolean)=>void};

export function NavigationRail({items,active,home,label,tagline,account,onCompactChange}:Props) {
  const uiText=useUiText();
  const rail=useRef<HTMLElement>(null);
  const list=useRef<HTMLElement>(null);
  const assistant=items.find(item=>item.ai);
  useLayoutEffect(()=>{
    const sidebar=rail.current;
    const nav=list.current;
    if (!sidebar || !nav) return;
    const measure=()=>{
      // 先还原完整布局，再逐级让出空间。每次读取都基于上一步的实际可用高度。
      sidebar.removeAttribute('data-hide-brand');
      sidebar.removeAttribute('data-compact');
      const hideBrand=sidebar.clientWidth>0 && nav.scrollHeight>nav.clientHeight;
      sidebar.toggleAttribute('data-hide-brand',hideBrand);
      const compact=hideBrand && nav.scrollHeight>nav.clientHeight;
      sidebar.toggleAttribute('data-compact',compact);
      onCompactChange(compact);
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(sidebar);
    for (const link of nav.children) observer.observe(link);
    return ()=>observer.disconnect();
  },[items,onCompactChange]);
  useEffect(()=>{
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({block:'nearest'});
  },[active]);
  function entry(item:AppShellNavItem) {
    const current=active===item.href;
    return <Link key={item.href} href={item.href} aria-label={uiText(item.label)} title={uiText(item.label)}
      aria-current={current?'page':undefined} className={item.ai?styles.ai:styles.link}>
      <item.icon className="size-[30px]"/>
      <span><UiLabel>{item.ai?'AI':item.short}</UiLabel></span>
      {!!item.badge&&item.badge>0&&<span className={styles.badge}><UiLabel>{item.badge>99?'99+':item.badge}</UiLabel></span>}
    </Link>;
  }
  return <aside ref={rail} className={styles.rail} aria-label={uiText(label+'侧栏')}>
    <div className={styles.panel}>
      <Link className={styles.logo} href={home} title={uiText(tagline)} aria-label={uiText('溯光 · '+tagline)}>
        <img src="/logo.png" alt="" width="38" height="38"/>
        <span><UiLabel>溯光</UiLabel></span>
      </Link>
      <nav aria-label={uiText(label+'主导航')} ref={list} className={styles.links}>{items.filter(item=>!item.ai).map(entry)}</nav>
    </div>
    {assistant&&entry(assistant)}
    {account}
  </aside>;
}

type AccountProps = {
  href?:string; active:boolean; name:string; avatar?:string; initial:string;
  label:string; meta?:ReactNode; logout:()=>void;
};

export function RailAccount({href,active,name,avatar,initial,label,meta,logout}:AccountProps) {
  const ui = useUiText();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLAnchorElement>(null);
  const face = <span className="grid size-[calc(100%-8px)] place-items-center overflow-hidden rounded-full bg-accent text-base font-semibold text-primary">
    {avatar ? <img src={avatar} alt="" className="size-full object-cover"/> : initial}
  </span>;
  return <footer className={styles.account}
    onPointerEnter={event => { if (event.pointerType === 'mouse') setOpen(true); }}
    onPointerLeave={event => {
      if (!event.currentTarget.contains(document.activeElement)) setOpen(false);
    }}
    onFocus={() => setOpen(true)}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => {
      if (event.key === 'Escape') {
        trigger.current?.focus();
        setOpen(false);
      }
    }}
  >
    {href ? <Link ref={trigger} href={href} onClick={() => setOpen(false)}
      aria-label={ui('个人中心') + ' · ' + name} aria-current={active?'page':undefined}>
      {face}
    </Link> : <div>{face}</div>}
    {open && <div className="absolute bottom-0 left-full w-60 pl-3">
      <div className="rounded-2xl border bg-card p-2 text-sm text-card-foreground shadow-lg">
        <div className="mb-1 border-b px-3 py-2">
          <p className="break-words font-semibold">{name}</p>
          <p className="mt-1 text-xs text-muted-foreground">{label}{meta && <> · {meta}</>}</p>
        </div>
        {href && <Link href={href} onClick={() => setOpen(false)}
          className="flex min-h-10 items-center gap-2 rounded-lg px-3 hover:bg-accent">
          <User className="size-4"/><UiLabel>个人中心</UiLabel>
        </Link>}
        <button type="button" className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-destructive hover:bg-destructive/10" onClick={logout}>
          <LogOut className="size-4"/><UiLabel>退出登录</UiLabel>
        </button>
      </div>
    </div>}
  </footer>;
}
