'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowBigUp, CornerDownLeft, Delete, Globe2, Keyboard, KeyboardOff, Check } from 'lucide-react';
import { type KeyboardLocale, emptyKeyboardState, getKeyboardRows, loadPinyin, pinyinCandidates, pressKey } from './engine';
import { canEdit, edit } from './editing';
import styles from './virtual-keyboard.module.css';

const names:Record<KeyboardLocale,string>={
  'zh-CN':'简体中文',en:'English',ug:'ئۇيغۇرچە',bo:'བོད་ཡིག','mn-Mong':'ᠮᠣᠩᠭᠣᠯ',ko:'한국어',
};
const messages:Record<KeyboardLocale,string[]>={
  'zh-CN':['打开辅助键盘','收起键盘','输入语言','切换键位','退格','空格','换行','完成','输入受限','拼音','叠字','正在加载','重试'],
  en:['Open keyboard','Hide keyboard','Input language','Shift','Backspace','Space','Return','Done','Input blocked','Pinyin','Stack','Loading','Retry'],
  ug:['كۇنۇپكا تاختىسى','تاقاش','كىرگۈزۈش تىلى','ئالماشتۇرۇش','ئۆچۈرۈش','بوشلۇق','يېڭى قۇر','تامام','چەكلەنگەن','پىنيىن','قاتلاش','يۈكلىنىۋاتىدۇ','قايتا سىناش'],
  bo:['མཐེབ་གཞོང་།','སྦ་བ།','སྐད་ཡིག','བརྗེ་བ།','སུབ་པ།','སྟོང་ཆ།','ཕྲེང་གསར།','ལེགས་གྲུབ།','ཚད་བཀག','སྒྲ་སྦྱོར།','བརྩེགས།','འཇུག་བཞིན།','བསྐྱར་དུ།'],
  'mn-Mong':['ᠲᠠᠷᠤᠭᠤᠯ','ᠬᠠᠭᠠᠬᠤ','ᠬᠡᠯᠡ','ᠰᠣᠯᠢᠬᠤ','ᠠᠷᠴᠢᠬᠤ','ᠵᠠᠢ','ᠮᠥᠷ','ᠪᠣᠯᠣᠪᠠ','ᠬᠢᠵᠠᠭᠠᠷ','ᠫᠢᠨ ᠶᠢᠨ','ᠳᠠᠪᠬᠤᠷ','ᠠᠴᠢᠶᠠᠯᠠᠬᠤ','ᠳᠠᠬᠢᠬᠤ'],
  ko:['키보드 열기','키보드 닫기','입력 언어','시프트','지우기','스페이스','줄바꿈','완료','입력 제한','병음','겹치기','불러오는 중','다시 시도'],
};
const numbers=['1234567890','@#%&*+-=/','()[]!?:;.,'].map(row=>Array.from(row));
const symbols=['~!$%^&*|_','<>[]{}/+-','.,:;"\'?!#@'].map(row=>Array.from(row));

export function VirtualKeyboard({locale}:{locale:KeyboardLocale}) {
  const [target,setTarget]=useState<HTMLElement|null>(null);
  const [lang,setLang]=useState(locale);
  useEffect(()=>setLang(locale),[locale]);
  useEffect(()=>{
    function focus() {
      const current=document.activeElement;
      if(current?.closest('[data-keyboard]'))return;
      setTarget(canEdit(current)?current:null);
    }
    function blur(){queueMicrotask(focus);}
    focus();
    document.addEventListener('focusin',focus,true);
    document.addEventListener('focusout',blur,true);
    return ()=>{
      document.removeEventListener('focusin',focus,true);
      document.removeEventListener('focusout',blur,true);
    };
  },[]);
  if(!target)return null;
  const host=target.closest('[role=dialog],[role=alertdialog],dialog')??document.body;
  return createPortal(<Panel target={target} locale={locale} lang={lang} change={setLang}/>,host);
}

function Panel({target,locale,lang,change}:{target:HTMLElement;locale:KeyboardLocale;lang:KeyboardLocale;change:(l:KeyboardLocale)=>void}){
  const [open,setOpen]=useState(false);
  const [shift,setShift]=useState(false);
  const [numeric,setNumeric]=useState(false);
  const [menu,setMenu]=useState(false);
  const [state,setState]=useState(emptyKeyboardState);
  const [blocked,setBlocked]=useState(false);
  const [dictionary,setDictionary]=useState<'loading'|'ready'|'failed'>('loading');
  const [retry,setRetry]=useState(0);
  const root=useRef<HTMLDivElement>(null);
  const [show,hide,language,shiftKey,remove,space,line,done,limited,pinyin,stack,loading,again]=messages[locale];

  function reset(){
    setState(emptyKeyboardState()); setBlocked(false); setMenu(false);setShift(false);setNumeric(false);
  }
  useLayoutEffect(()=>{reset();},[target,lang]);
  useEffect(()=>{
    if(!open||lang!=='zh-CN')return;
    let active=true;
    setDictionary('loading');
    loadPinyin().then(()=>{if(active)setDictionary('ready');},()=>{if(active)setDictionary('failed');});
    return ()=>{active=false;};
  },[open,lang,retry]);

  useLayoutEffect(()=>{
    if(!open)return;
    const original=target.getAttribute('inputmode');
    target.setAttribute('inputmode','none');
    const vk=(navigator as Navigator & {virtualKeyboard?:{hide:()=>void}}).virtualKeyboard;
    vk?.hide();
    function escape(e:KeyboardEvent) {
      if(e.key!=='Escape')return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setOpen(false);reset();
    }
    window.addEventListener('keydown',escape,true);
    return ()=>{
      window.removeEventListener('keydown',escape,true);
      if(original===null)target.removeAttribute('inputmode');
      else target.setAttribute('inputmode',original);
    };
  },[target,open]);

  useLayoutEffect(()=>{
    const panel=root.current;
    if(!panel)return;
    // 在模态框内保留焦点范围，并使用浏览器顶层避免 transform 祖先裁剪。
    if(panel.showPopover && !panel.matches(':popover-open'))panel.showPopover();
    const viewport=window.visualViewport;
    function position(){
      if(!panel)return;
      const box=target.getBoundingClientRect();
      const top=viewport?.offsetTop??0, left=viewport?.offsetLeft??0;
      const height=viewport?.height??innerHeight, width=viewport?.width??innerWidth;
      const above=box.top-top>top+height-box.bottom;
      const available=Math.max(box.top-top,top+height-box.bottom);
      const bounds=Math.max(100, Math.min(height-48, Math.max(156,available-12)));
      panel.hidden=!canEdit(target) || box.bottom<top || box.top>top+height || !box.width;
      if(panel.hidden)return;
      panel.style.width=(open?Math.min(680,width-12):40)+'px';
      panel.style.maxHeight=bounds+'px';
      const h=panel.offsetHeight;
      const y=open?(above?top+6:top+height-h-6):(above?box.top-h-4:box.bottom+4);
      const x=open?left+(width-panel.offsetWidth)/2:box.right-44;
      panel.style.left=Math.max(left+5,Math.min(x,left+width-panel.offsetWidth-5))+'px';
      panel.style.top=Math.max(top+4,Math.min(y,top+height-h-4))+'px';
    }
    position();
    const observer=new ResizeObserver(position);
    observer.observe(target);observer.observe(panel);
    window.addEventListener('scroll',position,true);
    window.addEventListener('resize',position);
    viewport?.addEventListener('resize',position);
    viewport?.addEventListener('scroll',position);
    return ()=>{
      observer.disconnect();
      window.removeEventListener('scroll',position,true);
      window.removeEventListener('resize',position);
      viewport?.removeEventListener('resize',position);
      viewport?.removeEventListener('scroll',position);
      if(panel.hidePopover && panel.matches(':popover-open'))panel.hidePopover();
    };
  },[target,open]);

  function choose(text:string){
    const accepted=edit(target,text);
    if(accepted)setState(emptyKeyboardState());
    setBlocked(!accepted);
  }
  function key(label:string){
    setBlocked(false);
    if(!state.buffer && !state.stack){
      if(label==='Backspace'){edit(target,'',true);return;}
      if(label==='Enter'){
        if(target instanceof HTMLInputElement){setOpen(false);reset();}
        else choose('\n');
        return;
      }
      if(numeric){choose(label);return;}
    }
    const next=pressKey(lang,state,label);
    if(next.text && !edit(target,next.text)){setBlocked(true);return;}
    setState(next.state);
    if(label!=='Backspace'&&!numeric)setShift(false);
  }
  const single=target instanceof HTMLInputElement;
  const candidates=lang==='zh-CN'&&state.buffer&&dictionary!=='loading'?pinyinCandidates(state.buffer):[];
  const rows=numeric?(shift?symbols:numbers):getKeyboardRows(lang,shift);
  return <div ref={root} popover="manual" data-keyboard="" data-no-i18n="" data-exam="" dir="ltr" lang={locale}
    className={styles.panel} data-open={open} role="group" aria-label={show}
    onMouseDown={event=>event.preventDefault()} onPointerDown={event=>{if(event.pointerType==='mouse')event.preventDefault();}}>
    {!open?<button type="button" title={show} aria-label={show} onClick={()=>setOpen(true)}><Keyboard size={20}/></button>:<>
      <div className={styles.bar}>
        <button type="button" aria-label={language} aria-expanded={menu} onClick={()=>setMenu(!menu)}>
          <Globe2 size={17}/><bdi lang={lang}>{lang==='zh-CN'?pinyin:names[lang]}</bdi>
        </button>
        <div className={styles.candidates} aria-live="polite">
          {blocked&&<span role="alert">{limited}</span>}
          {state.buffer&&<button type="button" onClick={()=>key('Enter')}>{state.buffer}</button>}
          {lang==='zh-CN'&&dictionary==='loading'&&<span>{loading}</span>}
          {lang==='zh-CN'&&dictionary==='failed'&&<button type="button" onClick={()=>setRetry(n=>n+1)}>{again}</button>}
          {candidates.map(word=><button type="button" lang="zh-CN" key={word} onClick={()=>choose(word)}>{word}</button>)}
        </div>
        <button type="button" aria-label={hide} title={hide} onClick={()=>{setOpen(false);reset();}}><KeyboardOff size={19}/></button>
      </div>
      {menu?<div className={styles.languages}>
        {(Object.keys(names) as KeyboardLocale[]).map(l=><button key={l} lang={l} type="button" aria-pressed={l===lang}
          onClick={()=>{change(l);setMenu(false);}}>{names[l]}{l===lang&&<Check size={16}/>}</button>)}
      </div>:<>
        {rows.map((row,i)=><div key={i} className={styles.row} lang={lang}>
          {row.map((value,j)=><button type="button" key={j} data-key={value} onClick={()=>key(value)}
            aria-pressed={value==='叠字'?state.stack:undefined}>{value==='叠字'?stack:value}</button>)}
        </div>)}
        <div className={styles.row}>
          <button type="button" aria-label={shiftKey} aria-pressed={shift} onClick={()=>setShift(!shift)}><ArrowBigUp size={21}/></button>
          <button type="button" aria-pressed={numeric} onClick={()=>{setNumeric(!numeric);setShift(false);}}>{numeric?'ABC':'123'}</button>
          <button type="button" className={styles.space} aria-label={space} onClick={()=>key(' ')}>{space}</button>
          <button type="button" aria-label={remove} onClick={()=>key('Backspace')}><Delete size={20}/></button>
          <button type="button" className={styles.enter} aria-label={single?done:line} onClick={()=>key('Enter')}>
            {single?<Check size={21}/>:<CornerDownLeft size={20}/>}
          </button>
        </div>
      </>}
    </>}
  </div>;
}
