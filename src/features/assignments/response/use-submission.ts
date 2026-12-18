import { localMessage } from '@/i18n/locale';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { draftKeyFor, restoreDraft } from '@/lib/student-assignment';
import { useAssignmentMonitor } from '@/hooks/use-assignment-monitor';
import { answerProblem, serializeAnswer } from './validation';
import type { AssignmentDetail, ReceivedPeerReview } from './types';

export function useSubmission(assignmentId:string, redoRequested:boolean, jump:(id:number)=>void) {
  const [now, setNow] = useState(() => Date.now());
  const [detail, setDetail] = useState<AssignmentDetail | null>(null);
  const [retry,setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('questions');
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savedAnswers,setSavedAnswers]=useState<Record<number,string>>();
  const [submitted, setSubmitted] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [myPeerReviews, setMyPeerReviews] = useState<ReceivedPeerReview[]>([]);
  useEffect(() => {
    if (!detail) return;
    const ticks = [detail.start_time, detail.end_time].map(Date.parse)
      .filter(time => time >= now).map(time => setTimeout(() => setNow(Date.now()),
        Math.min(2147483647, Math.max(0, time - Date.now() + 1))));
    return () => ticks.forEach(clearTimeout);
  }, [detail, now]);
  const redoMode = redoRequested && detail?.returned === true;
  const draftKey = detail ? draftKeyFor(detail.student_id, detail.id) : null;

  // ── 防作弊监督埋点（老师可配置是否禁止复制/粘贴/开发者工具）──
  const mConfig = (detail?.monitor_config as Partial<{ disable_copy: boolean; disable_paste: boolean; enable_fullscreen: boolean; disable_devtools: boolean }> | null) || {};
  const monitor = useAssignmentMonitor({
    disableCopy: !!mConfig.disable_copy,
    disablePaste: !!mConfig.disable_paste,
    disableDevtools: !!mConfig.disable_devtools,
  });

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setDetail(null);
    setLoadError('');
    setMyPeerReviews([]);
    setActiveTab('questions');
    apiFetch(`/api/student/assignments/${assignmentId}`, { signal: request.signal })
      .then(async res => {
        const body = await res.json();
        if (request.signal.aborted) return;
        if (!res.ok || !body.success) throw new Error(body.error || '加载失败');
        const work: AssignmentDetail = body.data;
        const existing = Object.fromEntries(work.answers.map(a => [a.question_id, a.student_answer ?? '']));
        const key = draftKeyFor(work.student_id, work.id);
        let raw = null;
        try {
          if (!work.is_submitted && (!work.returned || redoRequested)) raw = localStorage.getItem(key);
        } catch { /* Browser storage unavailable. */ }
        setAnswers(restoreDraft(work.questions.map(q => q.id), existing, raw));
        setSubmitted(work.is_submitted);
        setDetail({...work, questions:work.questions.map(q=>({
          ...q,default_score:work.question_scores?.[q.id] ?? q.default_score
        }))});
      })
      .catch(error => { if (!request.signal.aborted) setLoadError(error.message || '作业加载失败'); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [assignmentId, redoRequested,retry]);


  useEffect(() => {
    if (!detail?.grades_published) return;
    const request = new AbortController();
    apiFetch(`/api/student/peer-review?assignment_id=${assignmentId}&mine=1`,{signal:request.signal})
      .then(async response=>{
        const json=await response.json();
        if (!response.ok || !json.success) throw new Error();
        if (!request.signal.aborted) setMyPeerReviews(json.data || []);
      }).catch(()=>{if (!request.signal.aborted) toast.error(localMessage('同伴互评加载失败，请刷新后重试'));});
    return ()=>request.abort();
  }, [assignmentId,detail?.grades_published]);
  useEffect(() => {
    if (!draftKey || submitted || !detail || (detail.returned && !redoMode) || submitting) return;
    const persist = () => {
      try { localStorage.setItem(draftKey, JSON.stringify(answers)); }
      catch { /* Server-side draft saving remains available. */ }
    };
    const timer = setTimeout(persist, 500);
    window.addEventListener('pagehide', persist);
    return () => { clearTimeout(timer); window.removeEventListener('pagehide', persist); };
  }, [answers, submitted, detail, draftKey, redoMode, submitting]);

  const saveWork = async (draft: boolean) => {
    if (!detail || saving || submitting || uploads > 0 || (draft && submitted)) return;
    const busy = draft ? setSaving : setSubmitting;
    if (draftKey && !submitted) {
      try { localStorage.setItem(draftKey, JSON.stringify(answers)); } catch { /* Continue to server. */ }
    }
    busy(true);
    try {
      const res = await apiFetch('/api/student/assignments/submit', {
        method: 'POST',
        body: JSON.stringify({
          assignment_id: detail.id,
          answers: detail.questions.map(q => ({ question_id: q.id, student_answer: serializeAnswer(q.question_type, answers[q.id] ?? '') })),
          ...(draft ? { save_only: true } : { monitor: monitor.getMonitor() }),
        }),
      });
      const body = await res.json();
      if (!res.ok || !body.success) { toast.error(localMessage(body.error || '保存失败，请重试')); return; }
      if (draft) {
        setSavedAnswers(answers);
        return;
      }
      setSubmitted(true);
      setDetail({ ...detail, returned: false, is_submitted: true, my_score: null, grades_published: false });
      setActiveTab('questions');
      try { if (draftKey) localStorage.removeItem(draftKey); } catch { /* Storage disabled. */ }
      toast.success(localMessage('提交成功，教师复核并公布后可查看成绩'));
    } catch {
      toast.error(localMessage('未能确认保存结果，请检查网络并刷新核对'));
    } finally { busy(false); }
  };


  function submit() {
    if (!detail) return;
    for (const [index,q] of detail.questions.entries()) {
      const problem=answerProblem(q,answers[q.id] ?? '');
      if (problem) {
        toast.error(localMessage(`第 ${index+1} 题${problem}`));
        jump(q.id);
        return;
      }
    }
    return saveWork(false);
  }

  function updateAnswer(id:number, value:string) {
    setAnswers(current=>current[id]===value ? current : {...current,[id]:value});
  }

  return { detail,loading,loadError,reload:()=>setRetry(v=>v+1),activeTab,setActiveTab,redoMode,
    answers,updateAnswer,myPeerReviews,monitor,mConfig,now,
    controls:{saving,submitting,submitted,saved:savedAnswers===answers,uploads,save:()=>saveWork(true),submit},
    onUpload:(delta:number)=>setUploads(n=>n+delta),
  };
}
