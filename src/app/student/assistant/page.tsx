'use client';

import { ConfirmAction } from '@/features/admin/confirm-action';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useState, useRef, useEffect, useCallback } from 'react';
import { ConversationStarters } from '@/features/learning/conversation-starters';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { Sheet, SheetTitle, SheetTrigger, SheetContent } from '@/components/ui/sheet';
import { useSearchParams } from 'next/navigation';
import { readAssistantStream } from '@/lib/ai/assistant-stream';
import { apiFetch } from '@/lib/api-fetch';
import { ChevronLeft, History, SquarePen, Eraser, Loader2 } from 'lucide-react';
import { AssistantComposer } from '@/features/learning/assistant-composer';
import { Conversation, type Msg } from '@/features/learning/conversation';
import { SessionList, type SessionItem } from '@/features/learning/session-list';
import { toast } from 'sonner';

import { MAX_PENDING,parseAttach,readAttachment,type Attach } from '@/features/learning/assistant-attachments';

export default function AssistantPage() {
  const uiText=useUiText();
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [retrieval, setRetrieval] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const drafts=useRef(new Map<number|null,string>());
  const [messageError,setMessageError]=useState(false);
  const changeDraft=(value:string)=>{
    const text=value.slice(0,4000);
    if(text)drafts.current.set(activeId,text);
    else drafts.current.delete(activeId);
    setInput(text);
  };
  const [pending, setPending] = useState<Attach[]>([]);
  const inputRef=useRef<HTMLTextAreaElement>(null);
  const [sessionQuery,setSessionQuery]=useState('');
  const [showHistory,setShowHistory]=useState(false);
  const [historyError,setHistoryError]=useState(false);
  const [receiving,setReceiving]=useState(false);
  const [readingFiles,setReadingFiles]=useState(false);
  const streamRef=useRef<AbortController|null>(null);
  useEffect(()=>()=>streamRef.current?.abort(),[]);
  const fileRef = useRef<HTMLInputElement>(null);
  // 消息区自动滚动：发送/流式回显时滚到底部；用户上翻历史时暂停跟随
  const viewportRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  // 支持从其它功能带 ?q= 跳转：自动新建对话并提问
  const searchParams = useSearchParams();
  const autoAskRef = useRef<string | null>(null);

  // 手机软键盘会缩小可视视口，部分浏览器还会平移页面。
  useEffect(() => {
    const viewport = window.visualViewport;
    const panel = viewportRef.current;
    const log = scrollRef.current;
    if (!viewport || !panel || !log) return;
    const mobile = window.matchMedia('(width < 48rem)');
    const fit = () => {
      if (!mobile.matches || viewport.scale !== 1) return;
      panel.style.setProperty('--chat-height', viewport.height + 'px');
      panel.style.setProperty('--chat-top', viewport.offsetTop + 'px');
    };
    const observer = new ResizeObserver(() => {
      if (mobile.matches && nearBottomRef.current && log.querySelector('[role="log"]')?.childElementCount) {
        log.scrollTop = log.scrollHeight;
      }
    });
    observer.observe(log);
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    mobile.addEventListener('change', fit);
    return () => {
      observer.disconnect();
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
      mobile.removeEventListener('change', fit);
    };
  }, []);

  const activeSession = sessions.find((s) => s.id === activeId) || null;

  // 切换会话：按需加载消息
  // 竞态守卫：会话切换序号 + 当前会话 ID 快照，防止流式回复写入已切走的会话（串话）
  const sessionSeqRef = useRef(0);
  const activeIdRef = useRef<number | null>(null);
  const sending = useRef(false);
  const activate = useCallback((id: number | null) => {
    streamRef.current?.abort();
    setShowHistory(false);
    setSessionQuery('');
    sessionSeqRef.current++;
    activeIdRef.current = id;
    setActiveId(id);
    setInput(drafts.current.get(id)??'');
    setMessageError(false);
    nearBottomRef.current=true;
    setRetrieval(null);
    setLoadingMsgs(false);
    setMessages([]);
    setPending([]);
  }, []);
  const switchSession = useCallback(async (id: number) => {
    activate(id);
    const seq = sessionSeqRef.current;
    setLoadingMsgs(true);
    try {
      const res = await apiFetch(`/api/ai/assistant/session?id=${id}`);
      const d = await res.json();
      if (seq !== sessionSeqRef.current) return; // 过期响应丢弃
      if(!res.ok || !d.success || !Array.isArray(d.data?.messages)) throw new Error();
      const raw: Array<{ role: string; content: string; attachment?: string | null }> = d.data.messages;
      setMessages(raw.map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
        attachments: m.attachment ? [parseAttach(m.attachment)].filter(Boolean) as Attach[] : undefined,
      })));
    } catch {
      if (seq === sessionSeqRef.current) setMessageError(true);
    } finally {
      if (seq === sessionSeqRef.current) {
        setLoadingMsgs(false);
        if (window.matchMedia('(min-width: 48rem)').matches) inputRef.current?.focus();
      }
    }
  }, [activate]);

  // 会话列表。selectId 传 number 时加载指定会话；传 false 时只加载列表，不自动选中（供 ?q= 自动提问兜底，避免抢占新会话）
  const loadSessions = useCallback(async (selectId?: number | false) => {
    const seq = sessionSeqRef.current;
    setLoadingSessions(true);
    setHistoryError(false);
    try {
      const res = await apiFetch('/api/ai/assistant');
      const d = await res.json();
      if(!res.ok || !d.success) throw new Error();
      const list:SessionItem[]=d.data;
      if (seq !== sessionSeqRef.current) {
        setSessions(prev => [...prev, ...list.filter(s => !prev.some(existing => existing.id === s.id))]);
        return;
      }
      setSessions(list);
      if (selectId === false) {
        return;
      } else if (selectId != null) {
        await switchSession(selectId);
      } else if (list.length > 0) {
        await switchSession(list[0].id);
      } else {
        setMessages([]);
        activate(null);
      }
    } catch {
      if(seq===sessionSeqRef.current) setHistoryError(true);
    } finally {
      setLoadingSessions(false);
    }
  }, [switchSession, activate]);

  useEffect(() => {
    const q = (searchParams.get('q') || '').trim();
    void loadSessions(q ? false : undefined);
  }, [searchParams, loadSessions]);

  // 新消息 / 流式增量回显时自动下滑到底部；仅当用户停留在底部附近时跟随，避免打断上翻阅读
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !nearBottomRef.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, loadingMsgs]);

  // 新建对话
  const createSession = async () => {
    try {
      const res = await apiFetch('/api/ai/assistant/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const d = await res.json();
      if (d.success) {
        const s = d.data;
        setSessions((prev) => [{ id: s.id, title: s.title, updated_at: s.updated_at, message_count: 0 }, ...prev]);
        activate(s.id);
        setMessages([]);
        if (window.matchMedia('(min-width: 48rem)').matches) inputRef.current?.focus();
      } else toast.error(localMessage(d.error || '创建会话失败'));
    } catch { toast.error(localMessage('无法创建会话，请重试')); }
  };

  const [conversationAction,setConversationAction]=useState<{kind:'delete'|'clear';id:number}>();
  const [conversationBusy,setConversationBusy]=useState(false);

  // 删除会话
  const deleteSession = async (id: number) => {
    try {
      const response=await apiFetch('/api/ai/assistant/session?id='+id,{method:'DELETE'});
      if(!response.ok || !(await response.json()).success) throw new Error();
      drafts.current.delete(id);
      const rest = sessions.filter((s) => s.id !== id);
      setSessions(rest);
      if (activeIdRef.current === id) {
        if (rest.length > 0) await switchSession(rest[0].id);
        else { activate(null); }
      }
    } catch { toast.error(localMessage('删除失败，请刷新后重试')); }
  };

  // 清空当前对话（保留会话）
  const clearActive = async (activeId:number) => {
    if (loading) return;
    try {
      const response=await apiFetch('/api/ai/assistant/session', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: activeId, action: 'clear' }),
      });
      if(!response.ok || !(await response.json()).success) throw new Error();
      if (activeIdRef.current === activeId) activate(activeId);
      setSessions((prev) => prev.map((s) => s.id === activeId ? { ...s, message_count: 0 } : s));
    } catch { toast.error(localMessage('清空失败，请刷新后重试')); }
  };

  // 重命名
  const saveRename = async () => {
    if (editingId == null) return;
    const title = editTitle.trim();
    if (!title) { setEditingId(null); return; }
    try {
      const response=await apiFetch('/api/ai/assistant/session', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editingId, action: 'rename', title }),
      });
      if(!response.ok || !(await response.json()).success) throw new Error();
      setSessions((prev) => prev.map((s) => s.id === editingId ? { ...s, title } : s));
    } catch { toast.error(localMessage('重命名失败，请重试')); return; }
    setEditingId(null);
  };

  // 发送（流式 + 自动降级）。initSid 用于外部已建好新会话时显式指定，避免复用旧的激活会话
  const send = async (text: string, initSid?: number) => {
    const attachments = initSid ? [] : pending.slice();
    if (loading || readingFiles || sending.current || (!initSid && (loadingMsgs || messageError))) return;
    if (!text.trim() && attachments.length === 0) return;
    sending.current = true;
    setLoading(true);
    const seq = sessionSeqRef.current;
    // 若无激活会话，先新建一个
    let sid = initSid ?? activeId;
    if (sid == null) {
      try {
        const res = await apiFetch('/api/ai/assistant/session', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
        });
        const d = await res.json();
        if (d.success) {
          sid = d.data.id;
          setSessions((prev) => [{ id: sid!, title: d.data.title || '新的对话', updated_at: d.data.updated_at, message_count: 0 }, ...prev]);
          if (seq === sessionSeqRef.current) activate(sid);
        }
      } catch { /* Report creation failure below. */ }
      if (!sid || activeIdRef.current !== sid) {
        if (!sid) toast.error(localMessage('创建会话失败，请重试'));
        sending.current = false;
        setLoading(false);
        return;
      }
    }

    setMessages((prev) => [...prev, { role: 'user', content: text.trim(), attachments }]);
    drafts.current.delete(activeIdRef.current);
    if(!initSid) drafts.current.delete(activeId);
    setInput('');
    setPending([]);

    setMessages((prev) => [...prev, { role: 'assistant', content: '' }]);
    // 流式写入作用域标记：仅当仍停留在发起会话时才更新界面
    const sendScopeId = sessionSeqRef.current;
    const updateLast = (delta: string) => {
      if (sessionSeqRef.current !== sendScopeId) return; // 已切走会话，丢弃流式增量
      setMessages((prev) => {
        const next = [...prev];
        next[next.length - 1] = { role: 'assistant', content: next[next.length - 1].content + delta };
        return next;
      });
    };
    const setLast = (content: string) => {
      if (sessionSeqRef.current !== sendScopeId) return;
      setMessages((prev) => {
        const next = [...prev];
        next[next.length - 1] = { role: 'assistant', content };
        return next;
      });
    };

    const controller=new AbortController();
    streamRef.current=controller;
    setReceiving(true);
    try {
      const res = await apiFetch('/api/ai/assistant/stream', {
        signal:controller.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text.trim(),
          session_id: sid,
          attachments: attachments.map((a) => ({ type: a.type, name: a.name, size: a.size, dataUrl: a.dataUrl, text: a.text })),
        }),
      });
      if (sessionSeqRef.current === sendScopeId) setRetrieval(res.headers.get('X-Course-Retrieval'));
      const ctype = res.headers.get('content-type') || '';
      if (!res.ok && ![404,405].includes(res.status)) {
        const failure = await res.json().catch(() => null);
        setLast(failure?.error || '请求失败，请稍后重试');
        return;
      }
      if (!res.ok) {
        // 降级：回退非流式接口
        const fallback = await apiFetch('/api/ai/assistant', {
          signal:controller.signal,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text.trim(),
            session_id: sid,
            attachments: attachments.map((a) => ({ type: a.type, name: a.name, size: a.size, dataUrl: a.dataUrl, text: a.text })),
          }),
        });
        if (sessionSeqRef.current === sendScopeId) setRetrieval(fallback.headers.get('X-Course-Retrieval'));
        const data = await fallback.json();
        if (data.success) {
          setLast(data.data.reply);
          if (data.data.session_id) {
            const fid = data.data.session_id;
            setSessions((prev) => prev.some((s) => s.id === fid) ? prev : [{ id: fid, title: text.trim().slice(0, 20), updated_at: null, message_count: 0 }, ...prev]);
            if (sessionSeqRef.current === sendScopeId && fid !== sid) void switchSession(fid);
          }
        } else if (data.code === 'AI_NOT_CONFIGURED') {
          toast.error(localMessage(data.error), { duration: 8000 });
          setLast(data.error);
        } else {
          setLast('抱歉，出了点问题：' + (data.error || '请稍后重试'));
        }
      } else {
        if (!ctype.includes('text/event-stream') || !res.body) throw new Error('Unexpected response');
        const { sessionId: newSid, error: streamError, gotDelta } = await readAssistantStream(res.body, updateLast);
        // 会话标题（自动摘要）与计数刷新
        if (gotDelta) {
          setSessions((prev) => prev.map((s) =>
            s.id === (newSid ?? sid)
              ? { ...s, title: s.title === '新的对话' ? text.trim().slice(0, 20) : s.title, message_count: (s.message_count || 0) + 2 }
              : s
          ));
        }
        if(controller.signal.aborted) updateLast('\n\n> 已停止接收回复');
        else if (streamError && !gotDelta) setLast(streamError);
        else if (streamError) updateLast('\n\n> 回复中断，以上为已生成部分');
      }
    } catch {
      setLast(controller.signal.aborted?'已停止接收回复':'网络错误，请稍后重试');
    } finally {
      if(streamRef.current===controller){streamRef.current=null;setReceiving(false);}
      sending.current = false;
      setLoading(false);
      if (window.matchMedia('(min-width: 48rem)').matches) inputRef.current?.focus();
    }
  };

  // 带 ?q= 跳转：自动新建对话并发送该问题
  // 注意：必须在 send 声明之后定义，否则 React Compiler / react-hooks 报 "send accessed before declaration" TDZ 错误。
  useEffect(() => {
    const q = (searchParams.get('q') || '').trim();
    if (!q || autoAskRef.current === q) return;
    autoAskRef.current = q;
    const origin = sessionSeqRef.current;
    (async () => {
      try {
        const res = await apiFetch('/api/ai/assistant/session', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
        });
        const d = await res.json();
        if (origin!==sessionSeqRef.current) return;
        if (!d.success) throw new Error();
        const nsid: number = d.data.id;
        setSessions((prev) => [{ id: nsid, title: d.data.title || q.slice(0, 20), updated_at: d.data.updated_at, message_count: 0 }, ...prev]);
        activate(nsid);
        setMessages([]);
        setPending([]);
        send(q, nsid);
      } catch {
        if(origin===sessionSeqRef.current){setInput(q);toast.error(localMessage('未能创建会话，请重试'));}
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // ===== 附件上传 =====
  const handleAttach = async (files: FileList | null) => {
    if (!files) return;
    if (loading || readingFiles) return;
    const seq=sessionSeqRef.current;
    setReadingFiles(true);
    const picked = Array.from(files);
    let available=MAX_PENDING-pending.length;
    for (const f of picked) {
      if (seq!==sessionSeqRef.current) break;
      if (available<=0) { toast.error(localMessage(`每轮最多上传 ${MAX_PENDING} 个附件`)); break; }
      try {
        const attachment=await readAttachment(f);
        if(seq!==sessionSeqRef.current) break;
        available--;
        setPending(prev=>[...prev,attachment]);
      } catch(error) {
        if(seq===sessionSeqRef.current) toast.error(localMessage(error instanceof Error?error.message:'读取失败，请重试'));
      }
    }
    if (fileRef.current) fileRef.current.value = '';
    setReadingFiles(false);
  };
  const removePending = (idx: number) => setPending((prev) => prev.filter((_, i) => i !== idx));

  const sessionList = <SessionList {...{sessions,activeId,loading,loadingSessions,historyError,sessionQuery,setSessionQuery,
    editingId,setEditingId,editTitle,setEditTitle,createSession,loadSessions,saveRename,switchSession,deleteSession:id=>setConversationAction({kind:'delete',id})}}/>;

  return (
    <div ref={viewportRef} className="flex h-full overflow-hidden bg-card md:min-h-[26rem] md:rounded-xl md:border md:shadow-xs max-md:fixed max-md:inset-x-0 max-md:top-[var(--chat-top,0px)] max-md:h-[var(--chat-height,100dvh)] max-md:pt-[env(safe-area-inset-top)]">
      {conversationAction&&<ConfirmAction
        title={conversationAction.kind==='delete'?'删除对话':'清空对话'}
        action={conversationAction.kind==='delete'?'确认删除':'确认清空'} destructive busy={conversationBusy}
        onClose={()=>setConversationAction(undefined)} onConfirm={async()=>{
          if(conversationBusy)return;
          setConversationBusy(true);
          try {
            if(conversationAction.kind==='delete')await deleteSession(conversationAction.id);
            else await clearActive(conversationAction.id);
            setConversationAction(undefined);
          } finally { setConversationBusy(false); }
        }}>
        <UiLabel>{conversationAction.kind==='delete'?'删除此对话及其中的全部消息？':'清空当前对话的全部消息？'}</UiLabel>
      </ConfirmAction>}
      {/* 左侧会话栏（桌面） */}
      <aside className="hidden w-56 shrink-0 flex-col border-r bg-muted/35 p-3 lg:flex xl:w-64 xl:p-4">
        {sessionList}
      </aside>

      {/* 右侧聊天区 */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="relative flex min-h-14 shrink-0 items-center px-2 py-1.5 md:gap-2 md:border-b md:px-4">
          <Link href="/student/learn" aria-label={uiText("返回学习首页")} className="grid size-11 place-items-center rounded-full active:bg-muted md:hidden"><ChevronLeft className="size-6"/></Link>
          <Sheet open={showHistory} onOpenChange={setShowHistory}>
            <SheetTrigger asChild>
              <Button className="size-11 lg:hidden" size="icon" variant="ghost" aria-label={uiText("历史对话")} title={uiText("历史对话")}><History className="size-5"/></Button>
            </SheetTrigger>
            <SheetContent side="left" aria-describedby={undefined} className="w-[min(88vw,22rem)] gap-1 bg-card p-4 pt-[max(1rem,env(safe-area-inset-top))]">
              <SheetTitle className="mb-4"><UiLabel>历史对话</UiLabel></SheetTitle>{sessionList}
            </SheetContent>
          </Sheet>
          <FeatureIcon name="ai" className="hidden size-7 shrink-0 md:block"/>
          <div className="min-w-0 flex-1 max-md:absolute max-md:inset-x-24 max-md:text-center">
            <h2 className="truncate text-base font-semibold md:text-sm" title={activeSession?.title}>
              <span className="md:hidden">{activeSession?.title && activeSession.title!=='新的对话' ? activeSession.title : '溯光 AI'}</span>
              <span className="hidden md:inline">{activeSession?.title || <UiLabel>新的对话</UiLabel>}</span>
            </h2>
            {retrieval==='hybrid' && <p className="text-xs text-primary"><UiLabel>混合检索</UiLabel></p>}
            {retrieval==='keyword' && <p className="text-xs text-muted-foreground" title={uiText("本次未使用语义向量")}><UiLabel>关键词检索</UiLabel></p>}
          </div>
          <Button className="ms-auto size-11 lg:hidden" size="icon" variant="ghost" aria-label={uiText("新对话")} title={uiText("新对话")}
            onClick={createSession} disabled={loading}><SquarePen className="size-5"/></Button>
          {activeId && messages.length>0 && <Button aria-label={uiText("清空对话")} title={uiText("清空当前对话")} variant="ghost"
            className="text-muted-foreground hover:text-destructive max-md:size-11" disabled={loading} onClick={()=>{if(activeId)setConversationAction({kind:'clear',id:activeId});}}>
            <Eraser/><span className="hidden md:inline"><UiLabel>清空对话</UiLabel></span>
          </Button>}
        </header>

        {/* 消息区 */}
        <div
          ref={scrollRef}
          onScroll={() => {
            const el = scrollRef.current;
            if (el) nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2 md:p-5"
        >
          {loadingMsgs && (
            <div className="text-center py-8"><Loader2 className="w-5 h-5 animate-spin mx-auto text-muted-foreground" /></div>
          )}
          {messageError && activeId && <div role="alert" className="space-y-3 py-8 text-center text-sm">
            <p><UiLabel>会话加载失败</UiLabel></p><Button variant="outline" onClick={()=>switchSession(activeId)}><UiLabel>重新加载消息</UiLabel></Button>
          </div>}
          {!messageError && !loadingMsgs && messages.length === 0 && (
            <ConversationStarters onSelect={text=>{
              changeDraft(input?input+'\n'+text:text);
              inputRef.current?.focus({preventScroll:true});
            }}/>
          )}
          <Conversation key={activeId} messages={messages}/>
        </div>
        <AssistantComposer {...{inputRef,fileRef,loading,readingFiles,receiving,input,pending,send,handleAttach,removePending}}
          disabled={loadingMsgs||messageError} setInput={changeDraft} stop={()=>streamRef.current?.abort()}/>
      </div>
    </div>
  );
}
