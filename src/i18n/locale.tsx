'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { isLocale, makeTranslator, original, type Locale, type Messages } from './catalog';

const Keyboard=dynamic(()=>import('@/features/keyboard/virtual-keyboard').then(m=>m.VirtualKeyboard),{ssr:false});
const preference='tracinglight.ui.locale';
export function rememberLanguage(locale:unknown) {
  if(!isLocale(locale)) return;
  try { localStorage.setItem(preference,locale); } catch { /* 当前浏览器禁用存储 */ }
}

const load: Record<Exclude<Locale,'zh-CN'>,()=>Promise<{default:Messages}>> = {
  en:()=>import('./messages/en.json'),
  ug:()=>import('./messages/ug.json'),
  bo:()=>import('./messages/bo.json'),
  'mn-Mong':()=>import('./messages/mn-Mong.json'),
  ko:()=>import('./messages/ko.json'),
};
type Settings={locale:Locale;ui:typeof original;select:(value:string)=>void;busy:boolean;failed:boolean;unsaved:boolean};
const Context=createContext<Settings>({locale:'zh-CN',ui:original,select:()=>{},busy:false,failed:false,unsaved:false});

export function useLocale(){return useContext(Context);}
export function useUiText(){return useLocale().ui;}

let notifyText=original;
export function localMessage<T>(value:T) { return notifyText(value); }

export function LocaleProvider({children}:{children:ReactNode}) {
  const [active,setActive]=useState<Pick<Settings,'locale'|'ui'>>({locale:'zh-CN',ui:original});
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const sequence=useRef(0);
  const writes=useRef(Promise.resolve());
  const [unsaved,setUnsaved]=useState(false);
  const select=useCallback(async(value:string,store=true)=>{
    if (!isLocale(value)) return;
    const id=++sequence.current;
    setFailed(false);
    setBusy(true);
    try {
      const ui=value==='zh-CN'?original:makeTranslator((await load[value]()).default);
      if(id!==sequence.current)return;
      document.documentElement.lang=value;
      document.title=ui('溯光 TracingLight | 高校智慧教育AI平台');
      notifyText=ui;
      setActive({locale:value,ui});
      if(store) {
        rememberLanguage(value);
        if (/^\/(student|teacher|admin|ta)(\/|$)/.test(location.pathname)) {
          setUnsaved(false);
          writes.current=writes.current.then(async()=>{
            if (id!==sequence.current) return;
            const response=await fetch('/api/account',{
              method:'PATCH',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({ui_locale:value}),keepalive:true,signal:AbortSignal.timeout(8000),
            });
            if (!response.ok) throw new Error('LANGUAGE_SAVE_FAILED');
          }).catch(()=>{if(id===sequence.current) setUnsaved(true);});
        }
      }
    } catch {
      if (sequence.current===id) setFailed(true);
    } finally {
      if (sequence.current===id) setBusy(false);
    }
  },[]);
  useEffect(()=>{
    try {
      const saved=localStorage.getItem(preference);
      if(saved && saved!=='zh-CN')void select(saved,false);
    } catch { /* 浏览器禁用本地存储时沿用默认语言 */ }
    const sync=(event:StorageEvent)=>{
      if(event.key===preference)void select(event.newValue??'zh-CN',false);
    };
    window.addEventListener('storage',sync);
    return ()=>{window.removeEventListener('storage',sync);sequence.current++;};
  },[select]);
  const value=useMemo(()=>({...active,busy,failed,select,unsaved}),[active,busy,failed,select,unsaved]);
  return <Context.Provider value={value}>{children}<Keyboard locale={active.locale}/></Context.Provider>;
}

export function Label({children}:{children:ReactNode}) {
  const ui=useUiText();
  return typeof children==='string' ? ui(children) : children;
}

