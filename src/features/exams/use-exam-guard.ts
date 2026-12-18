import { useEffect } from 'react';
import type { ProctorConfig } from './take-types';

type Report = (type:string,severity:string,detail:Record<string,unknown>)=>void;

export function useExamGuard(enabled:boolean, cfg:ProctorConfig, report:Report) {
  useEffect(()=>{
    if (!enabled) return;
    const sent = new Map<string,number>();
    function warn(type:string) {
      const now=Date.now();
      if (now-(sent.get(type) ?? 0)<2000) return;
      sent.set(type,now);
      report(type,'warn',{});
    }
    const guard=(e:Event)=>{
      const input=(e as InputEvent).inputType;
      const paste=['paste','drop'].includes(e.type) || ['insertFromPaste','insertFromDrop','insertFromPasteAsQuotation'].includes(input);
      const copy=['copy','cut','dragstart'].includes(e.type) || input==='deleteByCut';
      const menu=e.type==='contextmenu';
      if ((paste && cfg.disable_paste) || (copy && cfg.disable_copy) || (menu && cfg.disable_devtools)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!menu) warn(paste?'paste':'copy');
      }
    };
    const types=['copy','cut','paste','dragstart','drop','beforeinput','contextmenu'];
    for (const type of types) window.addEventListener(type,guard,true);
    const violation=(e:SecurityPolicyViolationEvent)=>{
      if (e.effectiveDirective.startsWith('script-src')) warn('script_blocked');
    };
    const blur=()=>warn('blur');
    document.addEventListener('securitypolicyviolation',violation);
    window.addEventListener('blur',blur);
    // 仅报告可疑的页面内遮挡，保留合法的题目编辑器、菜单和对话框。
    const observer=new MutationObserver(changes=>{
      for (const change of changes) for (const node of change.addedNodes) {
        if (!(node instanceof HTMLElement) || node.closest('[role=dialog],[role=alertdialog],[data-radix-popper-content-wrapper],[data-sonner-toaster],[data-exam]')) continue;
        const style=getComputedStyle(node);
        if (style.position!=='fixed' || style.pointerEvents==='none' || node.hasAttribute('data-state')) continue;
        const bounds=node.getBoundingClientRect();
        if (bounds.width*bounds.height>innerWidth*innerHeight*0.15) warn('overlay');
      }
    });
    observer.observe(document.body,{childList:true,subtree:true});
    return ()=>{
      observer.disconnect();
      window.removeEventListener('blur',blur);
      document.removeEventListener('securitypolicyviolation',violation);
      for (const type of types) window.removeEventListener(type,guard,true);
    };
  },[enabled,cfg,report]);
}
