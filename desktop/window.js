// Embedded only in the WebView2 client. Do not attach controls to lessons in iframes.
(() => {
  if (window.top !== window || location.origin !== 'http://127.0.0.1:5000') return;
  const bridge = window.chrome.webview;
  const serviceSettings = false;
  const mount = () => {
    if (document.querySelector('tl-caption')) return;
    const theme = document.createElement('style');
    theme.textContent = `
      tl-caption, .app-shell > main > header { --caption-y: 23px; }
      tl-caption {
        position: fixed; inset: 0 0 auto; height: 0; z-index: 2147483600;
        color: #163f40; pointer-events: none; direction: ltr;
      }
      .dark tl-caption { color: #e7f9f8; }
      .app-shell > main > header {
        padding-right: 165px !important;
        app-region: drag;
        user-select: none;
      }
      .app-shell > main > header :is(a,button,input,select,[role="button"],[role="menu"],[role="dialog"]) {
        app-region: no-drag;
      }
      .app-shell > main > header > div:last-child {
        align-self: flex-start;
        margin-top: calc(var(--caption-y) - 1.25rem);
        app-region: no-drag;
      }
      @media (width >= 768px) {
        .app-shell > main > header:has(time) > div:last-child {
          margin-top: calc(var(--caption-y) - 2rem);
        }
      }
      body:has(.app-shell) tl-caption::before { display: none; }
      tl-caption::before {
        content: ""; position: fixed; inset: 0 154px auto 0; height: 42px;
        app-region: drag; pointer-events: auto;
      }
      body:not(:has(.app-shell)) > main > header.sticky { padding-right: 162px; }
      body:has(main > header.sticky) tl-caption { --caption-y: 28px; }
      body:has(main > header.sticky) tl-caption::before { height: 12px; }
      :root:fullscreen tl-caption, tl-caption[hidden],
      body:has([data-exam] #exam-lock-title) tl-caption { display: none !important; }
      @media (width < 768px) {
        .app-shell > main > header { padding-right: 126px !important; }
        .app-shell > main > header > div:last-child { margin-top: calc(var(--caption-y) - 1.375rem); }
        body:has(.app-shell > main > header.max-md\\:hidden) tl-caption { --caption-y: 18px; }
        .app-shell > main:has(> header.max-md\\:hidden) { padding-top: 36px; }
        body:has(.app-shell > main > header.max-md\\:hidden) tl-caption::before { display: block; height: 36px; }
      }
    `;
    document.head.append(theme);
    const caption = document.createElement('tl-caption');
    caption.setAttribute('role','group');
    caption.setAttribute('aria-label','窗口控制');
    const shadow = caption.attachShadow({mode: 'closed'});
    const styles = document.createElement('style');
    styles.textContent = `
      div { position: absolute; top: var(--caption-y); right: 10px; transform: translateY(-50%);
        display: flex; gap: 2px; align-items: center; pointer-events: auto; app-region: no-drag; }
      div::before { content: ""; width: 1px; height: 18px; background: currentColor; opacity: .15; margin-right: 8px; }
      aside { position: fixed; inset: 0; pointer-events: none; }
      i { position: absolute; app-region: no-drag; pointer-events: auto; user-select: none; touch-action: none; }
      button { display: grid; place-items: center; width: 42px; height: 34px; color: inherit;
        border: 0; padding: 0; border-radius: 9px; background: transparent; cursor: default;
        transition: background .12s, color .12s; app-region: no-drag; }
      button:hover { background: rgb(0 108 94 / 10%); }
      button:active { background: rgb(0 108 94 / 18%); }
      button:last-child:hover { color: white; background: #d83443; }
      button:last-child:active { background: #b32231; }
      button:focus-visible { outline: 2px solid #008272; outline-offset: -2px; }
      svg { pointer-events: none; }
      .page-progress {
        position: fixed; inset: 0 0 auto; height: 3px; overflow: hidden; pointer-events: none;
        background: rgb(0 123 105 / 15%);
      }
      .page-progress::after {
        content: ""; display: block; width: 38%; height: 100%;
        background: #00977e; border-radius: 0 4px 4px 0;
        animation: page-progress .9s ease-in-out infinite;
      }
      @keyframes page-progress { from { transform: translateX(-100%); } to { transform: translateX(265%); } }
      @media (width < 768px) { div { right: 4px; gap: 0; } div::before { margin-right: 5px; } button { width: 36px; } }
      @media (prefers-reduced-motion: reduce) {
        button { transition: none; }
        .page-progress::after { width: 100%; animation: none; }
      }
    `;
    const group = document.createElement('div');
    const edges = document.createElement('aside');
    edges.setAttribute('aria-hidden','true');
    // WMSZ_LEFT through WMSZ_BOTTOMRIGHT. No opaque padding between the page and window.
    ['w','e','n','nw','ne','s','sw','se'].forEach((side,index)=>{
      const grip=document.createElement('i');
      const corner=side.length===2;
      const style=grip.style;
      style.cursor=side+'-resize';
      style.width=corner?'10px':side==='s'||side==='n'?'100%':'5px';
      style.height=corner?'10px':side==='w'||side==='e'?'100%':'5px';
      style[side.includes('e')?'right':'left']='0';
      style[side.includes('s')?'bottom':'top']='0';
      if (corner) style.zIndex='1';
      grip.addEventListener('pointerdown',event=>{
        if (!event.isTrusted || !event.isPrimary || event.button!==0) return;
        event.preventDefault();
        bridge.postMessage('resize-'+(index+1));
      });
      edges.append(grip);
    });
    const progress = document.createElement('output');
    progress.className = 'page-progress';
    progress.setAttribute('role','status');
    progress.setAttribute('aria-label','正在打开页面');
    progress.hidden = true;
    shadow.append(styles,group,edges,progress);
    const svg = 'http://www.w3.org/2000/svg';
    const icons = {
      minimize: ['最小化','M3 8.5H13'],
      maximize: ['最大化','M4.5 3h7A1.5 1.5 0 0 1 13 4.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 11.5v-7A1.5 1.5 0 0 1 4.5 3Z'],
      restore: ['还原','M5 5V3.5A1.5 1.5 0 0 1 6.5 2h6A1.5 1.5 0 0 1 14 3.5v6a1.5 1.5 0 0 1-1.5 1.5H11 M3.5 5h6A1.5 1.5 0 0 1 11 6.5v6A1.5 1.5 0 0 1 9.5 14h-6A1.5 1.5 0 0 1 2 12.5v-6A1.5 1.5 0 0 1 3.5 5Z'],
      close: ['关闭','m3.5 3.5 9 9m0-9-9 9'],
    };
    function update(button,action) {
      const [title,path] = icons[action];
      button.title = title;
      button.setAttribute('aria-label',title);
      button.querySelector('path').setAttribute('d',path);
    }
    for (const action of ['minimize','maximize','close']) {
      const button = document.createElement('button');
      button.type = 'button';
      const icon = document.createElementNS(svg,'svg');
      for (const [key,value] of Object.entries({width:16,height:16,viewBox:'0 0 16 16',fill:'none',
        stroke:'currentColor','stroke-width':1.45,'stroke-linecap':'round','aria-hidden':'true'}))
        icon.setAttribute(key,String(value));
      icon.append(document.createElementNS(svg,'path'));
      button.append(icon);
      update(button,action);
      button.addEventListener('click',()=>bridge.postMessage(action));
      group.append(button);
    }
    let exam = false;
    let progressTimeout;
    const stopProgress = () => {
      clearTimeout(progressTimeout);
      progress.hidden = true;
    };
    const startProgress = () => {
      if (exam || caption.hidden) return;
      clearTimeout(progressTimeout);
      progress.hidden = false;
      progressTimeout = setTimeout(stopProgress,12000);
    };
    document.addEventListener('click',event=>{
      if (!event.isTrusted || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const link = event.target instanceof Element && event.target.closest('a[href]');
      if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
      const next = new URL(link.href,location.href);
      if (next.origin === location.origin && (next.pathname !== location.pathname || next.search !== location.search)) startProgress();
    });
    // Next.js commits client-side navigations through the browser history.
    window.navigation?.addEventListener('currententrychange',stopProgress);
    window.navigation?.addEventListener('navigateerror',stopProgress);
    window.addEventListener('pageshow',stopProgress);
    const resumeKey = 'tl-desktop-exam';
    const requestLock = () => {
      if (exam && document.fullscreenElement)
        document.exitFullscreen().catch(()=>{ /* A second window command may arrive during the same transition. */ });
    };
    bridge.addEventListener('message',({data})=>{
      if (data === 'attempted-exit') { requestLock(); return; }
      if (data === 'exam-ended') { localStorage.removeItem(resumeKey); return; }
      exam = data === 'exam';
      edges.hidden = data === 'maximized';
      caption.hidden = exam || data === 'fullscreen';
      if (caption.hidden) stopProgress();
      update(group.children[1],data === 'maximized' ? 'restore' : 'maximize');
      if (exam) {
        const id = location.pathname.match(/^\/student\/exams\/(\d+)\/take\/?$/)?.[1];
        if (id) localStorage.setItem(resumeKey,id);
      }
    });
    window.addEventListener('keydown',event=>{
      if (serviceSettings && !exam && event.isTrusted && event.ctrlKey && event.key === ',') {
        event.preventDefault();
        if (!event.repeat) bridge.postMessage('service');
        return;
      }
      if (!exam) return;
      const key=event.key.toLowerCase();
      if (key==='f5' || (event.altKey && ['arrowleft','arrowright','f4'].includes(key)) ||
          (event.ctrlKey && ['w','r','n','t','p','l'].includes(key))) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat && (key==='w' || key==='f4' || key.startsWith('arrow'))) requestLock();
      }
    },true);
    window.navigation?.addEventListener('navigate',event=>{
      if (exam && event.cancelable && event.navigationType==='traverse') event.preventDefault();
    });
    window.addEventListener('blur',()=>{
      if (!exam) return;
      // A real focus change uses the existing lock, event counter and teacher limit.
      // Ignore transient focus changes during the native fullscreen transition.
      setTimeout(()=>{
        if (exam && !document.hasFocus() && !document.hidden && document.fullscreenElement)
          document.exitFullscreen().catch(()=>{ /* The system already left fullscreen. */ });
      },300);
    });
    document.body.append(caption);
    bridge.postMessage('ready');
    // Resume only a matching server session on a fresh desktop launch.
    if (location.pathname === '/' && !sessionStorage.getItem('tl-desktop-opened')) {
      sessionStorage.setItem('tl-desktop-opened','1');
      const cached = localStorage.getItem('tracinglight_user');
      if (!cached) return;
      fetch('/api/account',{cache:'no-store',signal:AbortSignal.timeout(5000)})
        .then(response=>response.ok ? response.json() : null)
        .then(async result=>{
          const user = result?.data?.user;
          const previous = JSON.parse(cached);
          const routes = new Map([['student','/student/learn'],['teacher','/teacher/analytics'],['admin','/admin'],['assistant','/ta']]);
          let target = routes.get(user?.role);
          const pending = localStorage.getItem(resumeKey);
          if (user?.role === 'student' && pending && /^\d+$/.test(pending)) {
            const response = await fetch('/api/student/exams',{cache:'no-store',signal:AbortSignal.timeout(5000)});
            if (response.ok) {
              const {exams} = await response.json();
              if (exams.some(row=>row.id===Number(pending) && row.state==='in_progress'))
                target='/student/exams/'+pending;
              else localStorage.removeItem(resumeKey);
            }
          }
          if (user && previous?.id === user.id && previous.role === user.role && target
              && location.pathname === '/' && !navigator.userActivation.hasBeenActive
              && localStorage.getItem('tracinglight_user') === cached) location.replace(target);
        }).catch(()=>{ /* Keep the login form available when the session cannot be verified. */ });
    }
  };
  document.addEventListener('DOMContentLoaded',mount,{once:true});
})();
