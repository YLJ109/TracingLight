'use client';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { apiFetch } from '@/lib/api-fetch';
import { batchGradeJob } from '@/lib/grading-job-client';
import { useGradingRecovery } from '@/lib/use-grading-recovery';

import { useState, useEffect, useCallback , useRef } from "react";
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { AsyncState } from '@/components/ui/async-state';
import { ChoiceField } from '@/components/ui/workspace';
import { ChevronLeft, ChevronRight, Download, RefreshCw, Sparkles } from 'lucide-react';
import { scoreStatus, formatScore as fmt } from './score-display';
import { QuestionReview, type QuestionDetail } from './question-review';
import { StudentQueue, type QueueEntry } from './student-queue';
import { BackButton } from '@/components/ui/back-button';
import { isObjectiveType } from '@/lib/objective-grading';
import { toast } from 'sonner';
import { ArchivedWorkView, type ArchivedWork } from '@/features/assignments/archived-work';

interface GradingData {
  assignment: { id: number; title: string; total_score: number; course: { name: string } };
  student: { id: number; real_name: string; student_level: string };
  details: QuestionDetail[];
  archive?: ArchivedWork | null;
  summary: { totalScore: number; fullScore: number; gradedCount: number; totalCount: number };
}

const levelLabels: Record<string, string> = {
  top: '全优层',
  medium: '勤奋中等层',
  weak: '提升层',
};

const levelColors: Record<string, string> = {
  top: 'bg-yellow-100 text-yellow-800',
  medium: 'bg-amber-100 text-amber-800',
  weak: 'bg-red-100 text-red-800',
};


export function ReviewWorkspace({id}:{id:string}) {
  const uiText=useUiText();
  const router=useRouter();
  // 导出成绩 CSV：复用 /export（含每题得分、均分、未交清单）
  const handleExport = async () => {
    try {
      const res = await apiFetch(`/api/teacher/assignments/${id}/export`);
      if (!res.ok) { toast.error(localMessage('导出失败：' + ((await res.json().catch(() => ({ error: '' }))).error || ''))); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `作业成绩_${id}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast.success(localMessage('成绩已导出，请查收下载'));
    } catch {
      toast.error(localMessage('导出失败，请重试'));
    }
  };
  const [studentId, setStudentId] = useState<string>('');
  const [data, setData] = useState<GradingData | null>(null);
  const [grading, setGrading] = useState(false);

  // ── 批改台导航（上一份/下一份作业 + 上一人/下一人）──
  const [nav, setNav] = useState<{
    course_id: number;
    course_title?: string;
    sibling: { prev: { id: number; title: string } | null; next: { id: number; title: string } | null };
    queue: QueueEntry[];
    total_students: number;
  } | null>(null);

  const [question,setQuestion]=useState(0);
  const [draft,setDraft]=useState<{id:number;score:string;comment:string;revision?:string}>();
  const [saving,setSaving]=useState(false);
  const [failed,setFailed]=useState(false);
  const [navFailed,setNavFailed]=useState(false);
  const [reload,setReload]=useState(0);
  const [returnOpen,setReturnOpen]=useState(false);
  const [returnComment,setReturnComment]=useState('');
  const [returning,setReturning]=useState(false);
  const [confirmAllLoading,setConfirmAllLoading]=useState(false);
  const [regradeLoading,setRegradeLoading]=useState(false);
  const [confirmation,setConfirmation]=useState<{title:string;description:string;label:string;run:()=>void}>();
  const confirmationTrigger=useRef<HTMLElement|null>(null);
  const requestConfirmation=useCallback((next:NonNullable<typeof confirmation>)=>{
    confirmationTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    setConfirmation(next);
  },[]);
  const busy=saving||returning||grading||confirmAllLoading||regradeLoading;
  const fetchSeqRef=useRef(0);
  const navigate=useCallback((action:()=>void)=>{
    if(busy||returnOpen||confirmation)return;
    if(!draft&&!returnComment){action();return;}
    requestConfirmation({
      title:'放弃未保存的修改？',
      description:'未保存的评分、评语或退回理由将在离开后清除。',
      label:'放弃并继续',
      run:()=>{setDraft(undefined);setReturnComment('');action();},
    });
  },[busy,returnOpen,confirmation,draft,returnComment,requestConfirmation]);
  const goToStudent=useCallback((sid:number)=>{
    if(String(sid)===studentId)return;
    navigate(()=>{
      ++fetchSeqRef.current;
      setData(null);
      setQuestion(0);
      window.history.replaceState(null,'',window.location.pathname+'?studentId='+sid);
      setStudentId(String(sid));
    });
  },[studentId,navigate]);

  useEffect(()=>{
    const controller=new AbortController();
    setNavFailed(false);
    apiFetch('/api/teacher/assignments/'+id+'/nav',{signal:controller.signal})
      .then(r=>r.json()).then(json=>{
        if(controller.signal.aborted)return;
        if(!json.success)throw new Error();
        setNav(json.data);
        const queue:QueueEntry[]=json.data.queue;
        const wanted=Number(new URLSearchParams(window.location.search).get('studentId'));
        const first=queue.find(s=>s.studentId===wanted)??queue[0];
        if(first)setStudentId(String(first.studentId));
      }).catch(()=>{if(!controller.signal.aborted)setNavFailed(true);});
    return ()=>controller.abort();
  },[id,reload]);

  useEffect(()=>{
    if(!draft&&!returnComment)return;
    function warn(event:BeforeUnloadEvent){event.preventDefault();event.returnValue=true;}
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[draft,returnComment]);

  const goPrevStudent = useCallback(() => {
    if (!nav || !studentId) return;
    const cur = nav.queue.find((s) => s.studentId === Number(studentId));
    if (!cur || cur.index <= 0) { toast.info(localMessage('已经是第一份学生作业')); return; }
    goToStudent(nav.queue[cur.index - 1].studentId);
  }, [nav, studentId, goToStudent]);

  const goNextStudent = useCallback(() => {
    if (!nav || !studentId) return;
    const cur = nav.queue.find((s) => s.studentId === Number(studentId));
    if (!cur) { if (nav.queue.length) goToStudent(nav.queue[0].studentId); return; }
    if (cur.index >= nav.queue.length - 1) { toast.info(localMessage('已经是最后一份学生作业')); return; }
    goToStudent(nav.queue[cur.index + 1].studentId);
  }, [nav, studentId, goToStudent]);

  const goToAssignment=useCallback((aid:number)=>{
    navigate(()=>router.push('/teacher/assignments/'+aid+'/grade'));
  },[navigate,router]);

  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.shiftKey||document.querySelector('[role=dialog],[role=alertdialog],[role=listbox]'))return;
      if(e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable=true],[role=combobox]'))return;
      if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
      e.preventDefault();
      const prev=e.key==='ArrowLeft';
      if(e.altKey){
        const sibling=prev?nav?.sibling.prev:nav?.sibling.next;
        if(sibling)goToAssignment(sibling.id);
      }else if(prev)goPrevStudent();else goNextStudent();
    }
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[nav,goToAssignment,goPrevStudent,goNextStudent]);
  const fetchData = useCallback(async () => {
    if (!studentId) return;
    const seq = ++fetchSeqRef.current;
    try {
      const res = await apiFetch(`/api/teacher/assignments/${id}/students/${studentId}`);
      const json = await res.json();
      if (seq !== fetchSeqRef.current) return; // 过期响应
      if (json.success && json.data.student.id===Number(studentId) && json.data.assignment.id===Number(id)) {
        setData(json.data);

        setFailed(false);
        setNav(old=>old&&({...old,queue:old.queue.map(row=>row.studentId!==Number(studentId)?row:{
          ...row,gradedCount:json.data.summary.gradedCount,
          status:json.data.summary.gradedCount===row.totalQuestions?'completed':
            json.data.summary.gradedCount?'part':json.data.details.some((d:QuestionDetail)=>d.answer?.is_submitted)?'submitted':'pending'
        })}));
      } else {
        setFailed(true);
        setData(null);
      }
    } catch {
      if(seq===fetchSeqRef.current){setFailed(true);setData(null);}
    }
  },[id,studentId]);
  useEffect(()=>{
    setFailed(false);
    void fetchData();
    return ()=>{++fetchSeqRef.current;};
  },[fetchData]);

  const remaining = useGradingRecovery(fetchData, Number(id), Number(studentId));
  const gradingRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    setGrading(false);
    return () => { gradingRequest.current?.abort(); gradingRequest.current = null; };
  }, [id, studentId]);
  const handleBatchGrade = async () => {
    if (gradingRequest.current) return;
    const request = new AbortController();
    gradingRequest.current = request;
    setGrading(true);
    try {
      const res = await batchGradeJob({ assignment_id: Number(id), student_id: Number(studentId) }, request.signal);
      const json = await res.json();
      if (request.signal.aborted) return;
      if (json.success) {
        const failedCount = json.data.failed_count ?? 0;
        if (failedCount > 0) {
          toast.warning(localMessage(`已批改 ${json.data.graded_count} 题，${failedCount} 题批改失败`));
        } else {
          toast.success(localMessage(`批改完成！共批改 ${json.data.graded_count} 题`));
        }
        await fetchData();
      } else {
        toast.error(localMessage('批改失败：' + (json.error || '未知错误')));
      }
    } catch (e) {
      if (!request.signal.aborted) toast.error(localMessage(e instanceof Error ? e.message : '批改请求失败'));
    } finally {
      if (!request.signal.aborted) {
        gradingRequest.current = null;
        setGrading(false);
      }
    }
  };
  const handleReturn = async () => {
    if (!returnComment.trim()) {
      toast.error(localMessage('请填写退回理由，学生需据此改进'));
      return;
    }
    setReturning(true);
    try {
      const res = await apiFetch('/api/teacher/assignments/return', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignment_id: Number(id), student_id: Number(studentId), comment: returnComment }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(localMessage('已退回该学生的作业，学生可修改后重新提交'));
        setReturnOpen(false);
        setReturnComment('');
        await fetchData();
      } else {
        toast.error(localMessage('退回失败：' + (json.error || '未知错误')));
      }
    } catch {
      toast.error(localMessage('退回请求失败'));
    } finally {
      setReturning(false);
    }
  };

  const handleConfirmAll = useCallback(async () => {
    const unconfirmed = (data?.details || []).filter(
      (d) => d.grading?.status === 'completed' && d.grading.teacher_override_score == null && !d.grading.pending_review
    );
    if (unconfirmed.length === 0) {
      toast.info(localMessage('当前没有待确认的评分'));
      return;
    }
    setConfirmAllLoading(true);
    let ok = 0;
    try {
      for (const d of unconfirmed) {
        const g = d.grading!;
        const res = await apiFetch('/api/teacher/assignments/grade/override', {
          method: 'POST',
          body: JSON.stringify({ grading_task_id: g.id, override_score: g.total_score }),
        });
        const json = await res.json();
        if (json.success) ok += 1;
      }
      if(ok!==unconfirmed.length)toast.error(localMessage('部分确认失败，请核对后重试'));
      else toast.success(localMessage(`已批量确认 ${ok}/${unconfirmed.length} 题评分`));
    } catch (e) {
      console.error(e);
      toast.error(localMessage('部分确认失败，请重试'));
    } finally {
      await fetchData();
      setConfirmAllLoading(false);
    }
  }, [data, fetchData]);

  // 客观题按规则重算：重刷当前学生全部客观题为 0/满分（回刷历史部分分）
  const handleRegradeObjective = useCallback(async () => {
    if (!studentId) { toast.info(localMessage('请先选择学生')); return; }
    setRegradeLoading(true);
    try {
      const res = await apiFetch(`/api/teacher/assignments/${id}/regrade-objective`, {
        method: 'POST',
        body: JSON.stringify({ studentId: Number(studentId) }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(localMessage(json.pending_publication?'规则重算已保存，发布成绩后学生可见':
          `已按规则重算 ${json.updated} 道客观题（归零 ${json.correctedToZero}，修正为满分 ${json.correctedToFull}）`));
        await fetchData();
      } else {
        toast.error(localMessage('重算失败：' + (json.error || '未知错误')));
      }
    } catch {
      toast.error(localMessage('重算请求失败，请重试'));
    } finally {
      setRegradeLoading(false);
    }
  }, [id, studentId, fetchData]);

  const header=<header className="flex flex-wrap items-center gap-2 max-sm:[&_button]:h-11">
    <BackButton onClick={()=>navigate(()=>router.push('/teacher/assignments'))}/>
    <h1 className="mr-auto min-w-0 flex-1 break-all text-lg font-semibold sm:text-xl"><UiLabel>{nav?.course_title || '作业批改'}</UiLabel></h1>
    <div className="flex items-center gap-1 max-md:order-last max-md:w-full max-md:justify-between">
      <Button variant="ghost" disabled={busy||!nav?.sibling.prev} onClick={()=>nav?.sibling.prev&&goToAssignment(nav.sibling.prev.id)}><ChevronLeft/><UiLabel>上一份作业</UiLabel></Button>
      <Button variant="ghost" disabled={busy||!nav?.sibling.next} onClick={()=>nav?.sibling.next&&goToAssignment(nav.sibling.next.id)}><UiLabel>下一份作业</UiLabel><ChevronRight/></Button>
    </div>
    <Button variant="outline" onClick={handleExport}><Download/><UiLabel>导出成绩</UiLabel></Button>
  </header>;

  if(!nav||!data||failed||navFailed)return <div>{header}
    {navFailed||failed?<AsyncState state="error" error={uiText("加载批改信息失败")} onRetry={()=>navFailed?setReload(n=>n+1):void fetchData()}/>:
      nav&&!nav.queue.length?<AsyncState state="empty" emptyTitle="暂无学生"/>:<AsyncState state="loading"/>}
  </div>;

  const {student,details,summary}=data;
  if(data.archive)return <div className="space-y-4">
    {header}
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
      <h2 className="font-semibold">{data.assignment.title}</h2>
      <ChoiceField label={uiText("选择学生")} value={studentId}
        options={nav.queue.map(row=>({value:String(row.studentId),label:row.studentName}))} onChange={v=>goToStudent(Number(v))}/>
      <span className="ml-auto text-sm tabular-nums"><UiLabel>原成绩</UiLabel> {fmt(summary.totalScore)} / {fmt(summary.fullScore)}</span>
    </div>
    <ArchivedWorkView archive={data.archive} key={student.id}/>
  </div>;
  const pos=nav.queue.findIndex(row=>row.studentId===student.id);
  const submitted=details.some(d=>d.answer?.is_submitted);
  const confirmed=details.filter(d=>d.grading?.teacher_override_score!=null||d.grading?.pending_review).length;
  const detail=details[question];
  const grade=detail?.grading;
  const locked=busy||remaining>0;
  const objective=detail&&isObjectiveType(detail.question.question_type);
  const fixed=objective&&detail.question.question_type!=='fill_blank';
  const changed=!!draft&&draft.id!==grade?.id;
  const score=draft?.score??String(grade?.pending_review?.score??grade?.teacher_override_score??grade?.total_score??'');
  const comment=draft?.comment??grade?.pending_review?.comment??grade?.teacher_override_comment??'';

  async function suggestReportGrade(){
    if(!grade||locked||draft||gradingRequest.current)return;
    const request=new AbortController();
    gradingRequest.current=request;
    setGrading(true);
    try{
      const response=await apiFetch('/api/teacher/assignments/grade/suggest',{
        method:'POST',body:JSON.stringify({grading_task_id:grade.id}),signal:request.signal,
      });
      const payload=await response.json();
      if(request.signal.aborted)return;
      if(!response.ok||!payload.success){
        toast.error(localMessage(payload.error||'AI 重新批改失败'));
        if(response.status===409)await fetchData();
        return;
      }
      setDraft({id:grade.id,score:String(payload.data.score),comment:payload.data.comment.slice(0,1000),revision:payload.data.revision});
    }catch{
      if(!request.signal.aborted)toast.error(localMessage('AI 重新批改失败，请稍后重试'));
    }finally{
      if(gradingRequest.current===request){
        gradingRequest.current=null;
        setGrading(false);
      }
    }
  }

  async function save(){
    if(!grade||locked)return;
    const value=Number(score);
    if(!score.trim()||!Number.isFinite(value)||value<0||value>grade.full_score){
      toast.error(localMessage('请输入 0 至 '+grade.full_score+' 之间的分数'));
      return;
    }
    if(draft&&draft.id!==grade.id){toast.error(localMessage('批改版本已变化，请核对后重新编辑'));return;}
    setSaving(true);
    try{
      const res=await apiFetch('/api/teacher/assignments/grade/override',{
        method:'POST',body:JSON.stringify({grading_task_id:grade.id,override_score:value,override_comment:comment,expected_revision:draft?.revision})
      });
      const result=await res.json();
      if(!res.ok||!result.success){
        toast.error(localMessage(result.error||'复核失败'));
        if(res.status===409)await fetchData();
        return;
      }
      setDraft(undefined);
      toast.success(localMessage(result.pending_publication?'已保存修订，发布成绩后学生可见':'已保存第 '+(question+1)+' 题复核结果'));
      await fetchData();
    }catch{toast.error(localMessage('保存结果未确认，请刷新后核对'));}
    finally{setSaving(false);}
  }
  function jump(i:number){
    if(i!==question)navigate(()=>setQuestion(i));
  }
  return <div className="space-y-4">
    {header}
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-2 text-sm">
      <strong className="hidden text-base min-[83.125rem]:block">{student.real_name}</strong>
      <ChoiceField label={uiText("选择学生")} className="min-[83.125rem]:hidden" value={studentId}
        options={nav.queue.map(row=>({value:String(row.studentId),label:row.studentName}))} disabled={busy} onChange={v=>goToStudent(Number(v))}/>
      {student.student_level&&<Badge className={levelColors[student.student_level]}><UiLabel>{levelLabels[student.student_level]||student.student_level}</UiLabel></Badge>}
      <span className="border-l pl-3 text-muted-foreground"><UiLabel>得分</UiLabel> <b className="text-lg font-semibold text-primary">{fmt(summary.totalScore)}</b> / {fmt(summary.fullScore)}</span>
      <span><UiLabel>已批</UiLabel> {summary.gradedCount}/{summary.totalCount} <UiLabel>题</UiLabel></span>
      <span className="text-muted-foreground"><UiLabel>已确认</UiLabel> {confirmed} <UiLabel>题</UiLabel></span>
      <div className="ml-auto flex flex-wrap items-center gap-2 tabular-nums max-sm:w-full max-sm:justify-between max-sm:[&>button]:h-11">
        <Button size="sm" variant="ghost" disabled={busy||pos<=0} onClick={goPrevStudent}><ChevronLeft/><UiLabel>上一人</UiLabel></Button>
        {pos+1} / {nav.queue.length}
        <Button size="sm" variant="ghost" disabled={busy||pos>=nav.queue.length-1} onClick={goNextStudent}><UiLabel>下一人</UiLabel><ChevronRight/></Button>
      </div>
    </div>
    <div className="grid items-start gap-4 max-md:[&_button]:min-h-11 lg:grid-cols-[minmax(0,1fr)_288px] min-[83.125rem]:grid-cols-[192px_minmax(0,1fr)_288px] min-[100rem]:grid-cols-[220px_minmax(0,1fr)_340px]">
      <StudentQueue rows={nav.queue} current={student.id} select={goToStudent} disabled={busy}/>
      {detail?<div className="min-w-0 space-y-3">
        <QuestionReview detail={detail} idx={question} key={detail.question.id}/>
        <div className="flex items-center justify-between">
          <Button variant="outline" disabled={busy||!question} onClick={()=>jump(question-1)}><ChevronLeft/><UiLabel>上一题</UiLabel></Button>
          <span className="text-sm tabular-nums text-muted-foreground">{question+1} / {details.length}</span>
          <Button variant="outline" disabled={busy||question>=details.length-1} onClick={()=>jump(question+1)}><UiLabel>下一题</UiLabel><ChevronRight/></Button>
        </div>
      </div>:<AsyncState state="empty" emptyTitle="暂无题目"/>}
      <aside className="min-w-0 space-y-3 lg:sticky lg:top-4">
        <Card><CardContent className="space-y-3">
          {changed&&<div role="alert" className="space-y-2 rounded-lg bg-warning/10 p-3 text-sm text-warning">
            <p><UiLabel>原批改已失效。请核对未保存的内容。</UiLabel></p>
            <p className="break-words">{draft.score} <UiLabel>分 ·</UiLabel> {draft.comment}</p>
            <Button size="sm" variant="outline" onClick={()=>setDraft(undefined)}><UiLabel>使用最新记录</UiLabel></Button>
          </div>}
          <h2 className="font-semibold"><UiLabel>答题卡</UiLabel></h2>
          <div className="grid max-h-40 grid-cols-4 gap-2 overflow-y-auto p-1 min-[390px]:grid-cols-6 max-sm:[&>button]:h-11">
            {details.map((row,i)=>{
              const g=row.grading;
              const score=g?.teacher_override_score??g?.total_score;
              const status=g?.status==='completed' && score!=null ? scoreStatus(score,g.full_score)
                : {label:'待批',tile:'bg-muted text-muted-foreground'};
              return <button key={row.question.id} type="button" disabled={busy} aria-current={i===question}
                aria-label={uiText('第 '+(i+1)+' 题，'+status.label)} title={uiText(status.label)} onClick={()=>jump(i)}
                className={'h-9 rounded-md text-sm tabular-nums aria-current:ring-2 aria-current:ring-primary aria-current:ring-offset-1 '+status.tile}>{i+1}</button>;
            })}
          </div>
          <p className="flex gap-3 text-xs text-muted-foreground"><span className="text-primary"><UiLabel>满分</UiLabel></span><span className="text-warning"><UiLabel>部分得分</UiLabel></span><span className="text-error"><UiLabel>零分</UiLabel></span><UiLabel>待批</UiLabel></p>
          {changed?null:grade&&grade.status==='completed'?<form key={grade.id} className="space-y-3 border-t pt-3" onSubmit={e=>{e.preventDefault();void save();}}>
            <h2 className="font-semibold"><UiLabel>第</UiLabel> {question+1} <UiLabel>题复核</UiLabel></h2>
            <div className="flex items-center justify-between gap-2 text-sm">
              <label htmlFor="score"><UiLabel>{fixed?'规则判分':'教师确认分'}</UiLabel></label>
              <Input className="ml-auto w-20" id="score" type="number" required step="any" min={0} max={grade.full_score}
                readOnly={fixed} disabled={locked} value={score} onChange={e=>setDraft({id:grade.id,score:e.target.value,comment,revision:draft?.revision})}/>
              / {fmt(grade.full_score)}
            </div>
            <p className="text-xs text-muted-foreground"><UiLabel>{objective?'规则评分':'AI 评分'}</UiLabel> {fmt(grade.total_score)} <UiLabel>分 ·</UiLabel> <UiLabel>{grade.teacher_override_score!=null?'已确认':'待确认'}</UiLabel></p>
            {draft?.revision&&<p role="status" className="text-xs text-primary"><UiLabel>已填入 AI 建议，请核对评分和评语后保存。</UiLabel></p>}
            {grade.pending_review&&<p className="text-xs text-warning"><UiLabel>修订待公布</UiLabel></p>}
            <Textarea rows={3} maxLength={1000} value={comment} disabled={locked} aria-label={uiText("教师评语")} placeholder={uiText("教师评语（可选）")} onChange={e=>setDraft({id:grade.id,score,comment:e.target.value,revision:draft?.revision})}/>
            <Button type="submit" className="w-full" disabled={locked||(!draft&&(grade.teacher_override_score!=null||!!grade.pending_review))}><UiLabel>{saving?'保存中…':draft?'保存修改':'确认本题评分'}</UiLabel></Button>
            {draft&&<Button type="button" variant="ghost" disabled={locked} className="w-full" onClick={()=>setDraft(undefined)}><UiLabel>放弃修改</UiLabel></Button>}
          </form>:<p className="text-sm text-muted-foreground"><UiLabel>{submitted?'本题尚未批改':'学生尚未提交'}</UiLabel></p>}
        </CardContent></Card>
        {submitted&&<div className="grid gap-2">
          {detail?.question.question_type==='attachment'&&detail.answer?.is_submitted&&grade?.status==='completed'&&
            <Button variant="outline" disabled={locked||!!draft} onClick={()=>requestConfirmation({
              title:'AI 重新批改实验报告？',
              description:'报告中提取的文字会交给当前配置的 AI 服务生成建议。插图需要教师查阅原件，成绩在您保存前保持原样。',
              label:'生成批改建议',
              run:()=>void suggestReportGrade(),
            })}><Sparkles/><UiLabel>{grading?'AI 批改中…':'AI 重新批改'}</UiLabel></Button>}
          {summary.gradedCount<summary.totalCount&&<Button disabled={locked||!!draft} onClick={handleBatchGrade}><Sparkles/><UiLabel>{remaining||grading?'批改中…':'一键批改'}</UiLabel></Button>}
          {confirmed<summary.gradedCount&&<Button variant="outline" disabled={locked||!!draft} onClick={()=>requestConfirmation({
            title:'确认剩余评分？',
            description:'确认采用当前学生剩余 '+(summary.gradedCount-confirmed)+' 题的评分。',
            label:'确认评分',
            run:()=>void handleConfirmAll(),
          })}><UiLabel>确认剩余</UiLabel> {summary.gradedCount-confirmed} <UiLabel>题评分</UiLabel></Button>}
          <Button variant="ghost" disabled={locked||!!draft} onClick={()=>requestConfirmation({
            title:'重新计算客观题评分？',
            description:'按规则重新计算当前学生的客观题分数。',
            label:'确认重算',
            run:()=>void handleRegradeObjective(),
          })}><RefreshCw/><UiLabel>客观题按规则重算</UiLabel></Button>
          <Dialog open={returnOpen} onOpenChange={v=>{if(!returning)setReturnOpen(v);}}>
            <Button variant="ghost" className="text-warning" disabled={locked||!!draft} onClick={()=>setReturnOpen(true)}><UiLabel>退回重做</UiLabel></Button>
            <DialogContent>
              <DialogTitle><UiLabel>退回</UiLabel> {student.real_name} <UiLabel>的作业</UiLabel></DialogTitle>
              <p className="text-sm text-muted-foreground"><UiLabel>原批改记录将作废。学生收到退回理由后可以修改并重新提交。</UiLabel></p>
              <Textarea value={returnComment} maxLength={200} disabled={returning} onChange={e=>setReturnComment(e.target.value)} aria-label={uiText("退回理由")} placeholder={uiText("请填写退回理由")}/>
              <Button disabled={returning||!returnComment.trim()} onClick={handleReturn}><UiLabel>确认退回</UiLabel></Button>
            </DialogContent>
          </Dialog>
        </div>}
        {detail?.question.answer?.trim()&&<Card>
          <CardContent className="space-y-2">
            <h2 className="text-sm font-semibold"><UiLabel>参考答案</UiLabel></h2>
            <p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{detail.question.answer}</p>
          </CardContent>
        </Card>}
      </aside>
    </div>
    <AlertDialog open={!!confirmation} onOpenChange={open=>{if(!open)setConfirmation(undefined);}}>
      <AlertDialogContent onCloseAutoFocus={event=>{
        if(confirmationTrigger.current?.isConnected){
          event.preventDefault();
          confirmationTrigger.current.focus();
        }
      }}>
        <AlertDialogHeader>
          <AlertDialogTitle><UiLabel>{confirmation?.title}</UiLabel></AlertDialogTitle>
          <AlertDialogDescription><UiLabel>{confirmation?.description}</UiLabel></AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel><UiLabel>取消</UiLabel></AlertDialogCancel>
          <AlertDialogAction onClick={()=>{if(!busy)confirmation?.run();}}><UiLabel>{confirmation?.label}</UiLabel></AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
