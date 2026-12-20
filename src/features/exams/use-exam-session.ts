import { localMessage } from '@/i18n/locale';
import { fullscreenLimit } from '@/lib/exam-core';
import { useExamGuard } from './use-exam-guard';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useCurrentUser } from '@/lib/auth-helper';
import { useAnswerSave } from '@/features/exams/use-answer-save';
import { clearDraft,restoreDraft,draftKey,purgeExpiredDrafts,warningMinutes } from './local-draft';
import { apiFetch } from '@/lib/api-fetch';
import { toast } from 'sonner';
import { groupQuestionsBySection } from '@/lib/question-order';
import { sanitizeRichHTML } from '@/lib/rich-text';
import { hasAnswer,isMultiQ,isSubjective,type TakeData,type RestoredAnswer,type FsCover,type ProctorConfig } from './take-types';

function inExamFullscreen() {
  // Embedded hosts own the outer window. Their exam guard requires DOM fullscreen.
  const paper = document.fullscreenElement === document.documentElement;
  if (document.querySelector('tl-caption') || /TracingLight(?:Desktop|Android)\//.test(navigator.userAgent)) return paper;
  // A browser can acknowledge requestFullscreen before its actual window expands.
  // F11 has the reverse property: display mode changes with no fullscreenElement.
  const display = window.matchMedia('(display-mode: fullscreen)').matches;
  if (!paper && !display) return false;
  const { outerWidth, outerHeight, screen } = window;
  const fillsScreen = Math.abs(outerWidth - screen.width) <= 2 && Math.abs(outerHeight - screen.height) <= 2;
  // At non-default page zoom inner and outer pixels differ, but the aspect ratio
  // of a fullscreen viewport stays the same. A normal toolbar changes that ratio.
  return fillsScreen && (display ||
    Math.abs(window.innerHeight - window.innerWidth * screen.height / screen.width) <= 3);
}

export function useExamSession(){
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const { user, loading: authLoading } = useCurrentUser();
  const [data, setData] = useState<TakeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [marked, setMarked] = useState<Record<number, boolean>>({});
  const [remaining, setRemaining] = useState<number | null>(null);
  const [fsState, setFsState] = useState<'full' | 'mini'>('mini');
  // 收到考试配置前先隐藏答题区
  const [fsCover,setFsCover]=useState<FsCover>('greet');
  const [switchCount, setSwitchCount] = useState(0);
  const [feCount, setFeCount] = useState(0);
  const [showSubmit, setShowSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [forcing,setForcing]=useState(false);
  const [syncError,setSyncError]=useState(false);
  const forcingRef=useRef(false);
  const lastExit=useRef(0);
  const [autoSubmitted, setAutoSubmitted] = useState(false);
  const clock=useRef({deadline:'',now:0});
  const [submitError,setSubmitError]=useState(false);
  const [loadAttempt,retryLoad]=useState(0);

  const [activeQId, setActiveQId] = useState<number | null>(null);

  const answersRef = useRef(answers);
  const switchRef = useRef(0);
  const feRef = useRef(0);
  const submittedRef = useRef(false);
  const enteredFsRef = useRef(false);
  const markedRef = useRef(marked);
  const activeQRef = useRef<number | null>(null);
  useEffect(() => { markedRef.current = marked; }, [marked]);
  useEffect(() => { answersRef.current = answers; }, [answers]);
  useEffect(() => { switchRef.current = switchCount; }, [switchCount]);
  useEffect(() => { feRef.current = feCount; }, [feCount]);
  useEffect(() => { activeQRef.current = activeQId; }, [activeQId]);

  const cfg = useMemo<ProctorConfig>(() => data?.proctor_config ?? {}, [data]);

  const limit=fullscreenLimit(cfg);
  const exitFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => { /* Browser may already have exited. */ });
  };

  // 自动保存
  const snapshot = useCallback(() => {
    if (!data) return [];
    return data.paper.map((p) => {
      const v = answersRef.current[p.id] ?? '';
      // 简答/论述富文本提交前白名单清洗，编程代码(含<号)不受影响
      const cleaned = (p.question_type === 'short_answer' || p.question_type === 'essay') ? sanitizeRichHTML(v) : v;
      return { question_id: p.id, student_answer: cleaned, marked: markedRef.current[p.id] ?? false };
    });
  }, [data]);

  const {markEdited,save:saveAnswers,message:saveState,failed,revision:revisionRef,pending,initialize}=useAnswerSave(data,snapshot,submittedRef,clock);

  // Flush edits before the deadline, including the last interval between periodic saves.
  useEffect(() => {
    if (!data || submittedRef.current) return;
    markEdited();
    const delay = Math.min(400, Math.max(0, Date.parse(clock.current.deadline)-clock.current.now-Date.now()-2000));
    const timer = setTimeout(saveAnswers, delay);
    return () => clearTimeout(timer);
  }, [answers, marked, data, saveAnswers,markEdited]);

  // 自动交卷（到点 / 多次退全屏）
  const autoSubmit = useCallback(async (via: string) => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    setFsCover(null); // 确定为自动交卷，放行

    if(via!=='exceed')await pending.current;
    let submittedOk = false;
    try {
      const res = await apiFetch(`/api/student/exams/${id}/submit`, { method: 'POST',signal:AbortSignal.timeout(12000),
        body: JSON.stringify({ answers: snapshot(),revision:revisionRef.current,attempt_id:data?.attempt.id }) });
      submittedOk = res.ok && (await res.json()).ok===true;
    } catch { submittedOk = false; }
    if (!submittedOk) {
      // 交卷失败：复位门控与遮罩，让学生可重试，绝不误报「已交卷」
      submittedRef.current = false;
      setSubmitting(false);
      setSubmitError(true);
      toast.error(localMessage('自动交卷失败，请重试'));
      return;
    }
    setAutoSubmitted(true); setShowSubmit(true);
    setSubmitting(false);
    exitFullscreen();
  }, [id,snapshot,pending,revisionRef,data]);

  useEffect(()=>{
    if (autoSubmitted && data) clearDraft(draftKey(data.student.id,data.exam.id),data.attempt.id);
  },[autoSubmitted,data]);

  const previousSeconds=useRef<number|null>(null);
  // ── 定时：倒计时 → 到点自动交卷 ──
  useEffect(() => {
    if (!data) return;
    const tick = () => {
      const ms = Date.parse(clock.current.deadline)-Date.now()-clock.current.now;
      if (ms <= 0) { setRemaining(0); if(!submitError) void autoSubmit('exceed'); return; }
      const seconds = Math.ceil(ms/1000);
      const warning = warningMinutes(previousSeconds.current,seconds);
      if (warning && !submittedRef.current) toast.warning(localMessage('考试剩余时间不超过 '+warning+' 分钟，请检查未答和标记题目'),{duration:6000});
      previousSeconds.current=seconds;
      setRemaining(seconds);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [data,submitError,autoSubmit]);

  const overLimit = useCallback((exits:number,switches:number) =>
    (limit!==null && cfg.fullscreen_locked!==false && exits>limit) || switches>(cfg.max_switch??3),
  [cfg,limit]);

  const logEvent = useCallback((type:string,severity:string,detail:Record<string,unknown>)=>{
    if (!data || submittedRef.current) return;
    const exits=feRef.current;
    const switches=switchRef.current;
    const over=overLimit(exits,switches);
    if (over) {
      if (forcingRef.current) return;
      forcingRef.current=true;
      setForcing(true);
      setSyncError(false);
      setShowSubmit(false);
      setFsCover('locked');
    }
    const send=async()=>{
      // 等待在途保存更新版本，最后一次修改与超限事件同请求提交，普通监考事件不附带作答。
      if (over) await pending.current;
      const response=await apiFetch(`/api/student/exams/${id}/proctor`,{
        method:'POST',signal:AbortSignal.timeout(10000),
        body:JSON.stringify({attempt_id:data.attempt.id,events:[{type,severity,detail}],switch_count:switches,fullscreen_exit_count:exits,
          ...(over ? {answers:snapshot(),revision:revisionRef.current} : {})}),
      });
      if (!response.ok) throw new Error();
      const result=await response.json();
      if (result.auto_submitted||result.finished) {
        if (result.used_saved_answers) toast.warning(localMessage('答卷版本已变化或考试已截止，已按服务器保存的作答交卷'));
        submittedRef.current=true;
        setFsCover(null);
        setAutoSubmitted(true);
        setShowSubmit(true);
        exitFullscreen();
      } else if (over) throw new Error();
    };
    void send().catch(()=>{
      if (over) {forcingRef.current=false;setSyncError(true);}
      toast.error(localMessage('监考状态同步失败，请检查网络'));
    });
  },[id,data,overLimit,pending,snapshot,revisionRef]);
  useExamGuard(!!data && !autoSubmitted,cfg,logEvent);

  const acceptFullscreen = useCallback(()=>{
    if (forcingRef.current || submittedRef.current || overLimit(feRef.current,switchRef.current)) return;
    enteredFsRef.current=true;
    setFsState('full');
    setFsCover(null);
  },[overLimit]);

  const enterFullscreen = useCallback(async()=>{
    if (forcingRef.current || submittedRef.current) return;
    try {
      if (!inExamFullscreen() && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (inExamFullscreen()) acceptFullscreen();
      else if (document.fullscreenElement) {
        window.setTimeout(() => {
          if (document.fullscreenElement && !inExamFullscreen() && !submittedRef.current) {
            toast.error(localMessage('窗口尚未全屏，请按 F11 进入全屏后继续答题'));
          }
        }, 900);
      }
    } catch { toast.error(localMessage('未能进入全屏，请允许全屏或使用支持全屏的浏览器')); }
  },[acceptFullscreen]);

  const lockAfterExit = useCallback(()=>{
    if (!data || cfg.fullscreen_locked===false || submittedRef.current || !enteredFsRef.current) return;
    enteredFsRef.current=false;
    lastExit.current=Date.now();
    setShowSubmit(false);
    setFsState('mini');
    setFsCover('locked');
    const count=++feRef.current;
    setFeCount(count);
    logEvent('fullscreen_exit',limit!==null && count>=limit?'red':'warn',{count});
  },[data,cfg,limit,logEvent]);

  const onFsChange = useCallback(()=>{
    if (!data || cfg.fullscreen_locked===false) return;
    if (inExamFullscreen()) acceptFullscreen();
    else lockAfterExit();
  },[data,cfg.fullscreen_locked,acceptFullscreen,lockAfterExit]);

  const onVisChange = useCallback(() => {
    if (document.hidden && data && !submittedRef.current && !forcingRef.current && Date.now()-lastExit.current>700) {
      switchRef.current += 1;
      setSwitchCount(switchRef.current);
      logEvent('switch_away', switchRef.current >= (cfg?.max_switch ?? 3) ? 'red' : 'warn', {});
    }
  }, [data, cfg, logEvent]);

  // 快捷键拦截 + 客观题键盘作答
  const onKeyDown = useCallback((e: KeyboardEvent) => {
    if (!data || submittedRef.current) return;
    const key=e.key.toLowerCase();
    const mod=e.ctrlKey || e.metaKey;
    if (key==='f11' && cfg.fullscreen_locked!==false && enteredFsRef.current && document.fullscreenElement) {
      e.preventDefault(); e.stopImmediatePropagation();
      exitFullscreen();
      return;
    }
    if (cfg.disable_devtools && (key==='f12' || (mod && (e.shiftKey||e.altKey) && ['i','j','c','k'].includes(key)) ||
        (mod && ['u','s','p'].includes(key)))) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) logEvent('devtools','red',{key:e.key});
      return;
    }
    const copy=cfg.disable_copy && ((mod && ['c','x','insert'].includes(key)) || (e.shiftKey && key==='delete'));
    const paste=cfg.disable_paste && ((mod && key==='v') || (e.shiftKey && key==='insert'));
    if (copy || paste) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) logEvent(copy?'copy':'paste','warn',{});
      return;
    }
    if (cfg?.disable_zoom && ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0'].includes(e.key))) e.preventDefault();

    // 客观题键盘作答（避免与输入冲突）
    if (submittedRef.current || fsCover || showSubmit || remaining===0 || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || t.closest('[role=dialog]'))) return;
    if (!data) return;
    const qid = activeQRef.current;
    if (!qid) return;
    const q = data.questions.find((x) => x.id === qid);
    if (!q) return;
    if (isSubjective(q.question_type) || q.question_type === 'judgment' || q.question_type === 'fill_blank') return;
    const target = (q.options || []).find((o) => o.key === e.key.toUpperCase());
    if (!target) return;
    e.preventDefault();
    setAnswers((p) => {
      const cur = (p[q.id] ?? '').split(',').filter(Boolean);
      if (isMultiQ(q.question_type)) {
        const next = cur.includes(target.key) ? cur.filter((k) => k !== target.key) : [...cur, target.key];
        return { ...p, [q.id]: next.join(',') };
      }
      return { ...p, [q.id]: target.key };
    });
  }, [cfg,data,logEvent,fsCover,showSubmit,remaining]);

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  },[onKeyDown]);

  // ── 自动保存定时 + 心跳 ──
  const saveTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const heartbeatTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  useEffect(() => {
    if (!data) return;
    saveTimer.current = setInterval(saveAnswers, 15000);
    const hb = (cfg?.heartbeat_seconds ?? 15) * 1000;
    heartbeatTimer.current = setInterval(async () => {
      if(submittedRef.current || forcingRef.current)return;
      if(overLimit(feRef.current,switchRef.current)) {
        logEvent('heartbeat','info',{});
        return;
      }
      try {
        const r = await apiFetch(`/api/student/exams/${id}/proctor`, { method: 'POST',signal:AbortSignal.timeout(10000), body: JSON.stringify({ attempt_id:data.attempt.id, events: [{ type: 'heartbeat' }], switch_count: switchRef.current, fullscreen_exit_count: feRef.current }) });
        if (!r.ok) throw new Error('PROCTOR_SYNC_FAILED');
        const j = await r.json();
        if(j.deadline)clock.current={deadline:j.deadline,now:j.now-Date.now()};
        if (j?.auto_submitted || j?.finished) {setFsCover(null);submittedRef.current=true;setAutoSubmitted(true);setShowSubmit(true);exitFullscreen();}
      } catch {toast.error(localMessage('监考连接中断，正在等待重连'));}
    }, hb);
    return () => { clearInterval(saveTimer.current); clearInterval(heartbeatTimer.current); };
  }, [data,id,cfg,logEvent,overLimit,saveAnswers]);

  const beforeUnload = useCallback((e: BeforeUnloadEvent) => {
    if (submittedRef.current) return;
    if(!pending.current)void saveAnswers();
    e.preventDefault(); e.returnValue = '';
  }, [saveAnswers,pending]);

  // 全屏变化 + 可见性监听
  useEffect(() => {
    const display=window.matchMedia('(display-mode: fullscreen)');
    display.addEventListener('change',onFsChange);
    window.addEventListener('resize', onFsChange);
    document.addEventListener('fullscreenchange', onFsChange);
    onFsChange();
    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      display.removeEventListener('change',onFsChange);
      window.removeEventListener('resize',onFsChange);
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [onFsChange, onVisChange, beforeUnload]);

  // ── 加载数据 + 续考恢复 ──
  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== 'student') { window.location.href = '/'; return; }
    const request=new AbortController();
    purgeExpiredDrafts();
    const load = async () => {
      try {
        const res = await apiFetch(`/api/student/exams/${id}/take`,{signal:AbortSignal.any([request.signal,AbortSignal.timeout(15000)])});
        const j = await res.json();
        if(request.signal.aborted)return;
        if (j.already_submitted) { clearDraft(draftKey(user.id,Number(id))); window.location.href = `/student/exams/${id}/result`; return; }
        if (!res.ok) { toast.error(localMessage(j.error || '加载失败')); router.push('/student/exams'); return; }
        switchRef.current=j.attempt.switch_count??0;
        feRef.current=j.attempt.fullscreen_exit_count??0;
        setSwitchCount(switchRef.current);
        setFeCount(j.attempt.fullscreen_exit_count??0);
        if(j.student?.id!==user.id || j.exam.id!==Number(id)) {
          toast.error(localMessage('账号或考卷发生变化，请重新进入'));
          router.replace('/student/exams');
          return;
        }
        const {draft,source,stale}=await restoreDraft(j);
        if(request.signal.aborted)return;
        if(draft) toast.info(localMessage(source==='tab'?'已恢复本标签页的作答，正在同步':'已恢复本机加密草稿，正在同步'));
        else if(stale)toast.warning(localMessage('答卷版本已变化，已载入服务器记录，请核对作答'));
        initialize(j,!!draft);
        clock.current={deadline:j.exam.deadline,now:j.now-Date.now()};
        const locked=j.proctor_config.fullscreen_locked!==false;
        const full=locked && inExamFullscreen();
        enteredFsRef.current=full;
        setFsState(full?'full':'mini');
        setFsCover(!locked || full ? null : feRef.current>0 ? 'locked' : 'greet');
        setData(j);
        const a: Record<number, string> = {}; const m: Record<number, boolean> = {};
        const rich = new Set((j as TakeData).paper.filter(q=>q.question_type==='short_answer'||q.question_type==='essay').map(q=>q.id));
        (draft ?? j.answers ?? []).forEach((x: RestoredAnswer) => {
          const value = x.student_answer ?? '';
          a[x.question_id] = rich.has(x.question_id) ? sanitizeRichHTML(value) : value;
          if (x.marked) m[x.question_id] = true;
        });
        setAnswers(a); setMarked(m);
      } catch { if(request.signal.aborted)return;toast.error(localMessage('网络异常')); }
      setLoading(false);
    };
    void load();
    return ()=>request.abort();
  }, [id,user,authLoading,loadAttempt,initialize,router]);

  const handleSubmit = async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    setFsCover(null);

    try {
      await pending.current;
      const res = await apiFetch(`/api/student/exams/${id}/submit`, { method: 'POST',signal:AbortSignal.timeout(12000), body: JSON.stringify({ answers: snapshot(),revision:revisionRef.current,attempt_id:data?.attempt.id }) });
      const j = await res.json();
      if (!res.ok || j.ok!==true) {
        submittedRef.current = false;
        toast.error(localMessage(j.error || '交卷失败'));
        return;
      }
      setAutoSubmitted(true);
      setShowSubmit(true);
      exitFullscreen();
    } catch {
      toast.error(localMessage('网络异常'));
      submittedRef.current = false;
    } finally {
      setSubmitting(false);
      // 交卷等待时会抑制全屏事件，网络失败后需补记这次退出并恢复锁屏。
      if (!submittedRef.current && cfg.fullscreen_locked!==false && !inExamFullscreen()) {
        if (enteredFsRef.current) lockAfterExit();
        else setFsCover('greet');
      }
    }
  };

  const answeredCount = useMemo(() => data ? data.paper.filter((p) => hasAnswer(p.question_type,answers[p.id])).length : 0, [data, answers]);
  const markedCount = useMemo(() => data ? data.paper.filter((p) => marked[p.id]).length : 0, [data, marked]);

  // 题目分区：客观题区在上、主观题区在下；区内按题型连续排列（统一顺序，来自 question-order）
  const sections = useMemo(() => {
    if (!data) return [];
    return groupQuestionsBySection(data.paper.map((p) => ({ ...p })));
  }, [data]);
  // 连续题号（客观题1..N，主观题N+1..M）
  const displayNum = useMemo(() => {
    const map: Record<number, number> = {};
    let n = 1;
    for (const s of sections) for (const it of s.items) map[it.id] = n++;
    return map;
  }, [sections]);


  const firstBlank = sections.flatMap(s=>s.items).find(q=>!hasAnswer(q.question_type,answers[q.id]));
  const goToQuestion = (questionId:number)=>{
    setActiveQId(questionId);
    requestAnimationFrame(()=>{
      const target=document.getElementById('exam-q-'+questionId);
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'start'});
    });
  };

  return {id,data,loading,firstBlank,goToQuestion,answers,setAnswers,marked,setMarked,activeQId,setActiveQId,markedCount,answeredCount,
    displayNum,sections,remaining,fsCover,fsState,cfg,showSubmit,setShowSubmit,submitting,autoSubmitted,
    enterFullscreen,handleSubmit,saveState,failed,saveAnswers,switchCount,feCount,limit,logEvent,forcing,syncError,autoSubmit,submitError,
    reload:()=>{setLoading(true);retryLoad(n=>n+1);}};
}
export type ExamSession=ReturnType<typeof useExamSession>;
