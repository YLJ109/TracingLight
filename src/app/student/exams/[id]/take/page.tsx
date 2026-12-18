'use client';
import { Label as UiLabel } from '@/i18n/locale';
import { ExamCapture } from '@/features/exams/exam-capture';
import { PageFrame } from '@/components/ui/workspace';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { formatClock } from '@/lib/date';
import { Clock,FileText,Maximize2,ShieldAlert,Loader2,Lock,ShieldCheck,Keyboard,Eye } from 'lucide-react';
import { ExamPaper } from '@/features/exams/paper';
import { PaperNavigation } from '@/features/exams/paper-navigation';
import { useExamSession } from '@/features/exams/use-exam-session';

export default function ExamTakePage(){
  const session=useExamSession();
  const {id,data,loading,remaining,fsCover,fsState,cfg,showSubmit,setShowSubmit,submitting,autoSubmitted,
    enterFullscreen,handleSubmit,saveState,failed,saveAnswers,switchCount,feCount,limit,logEvent,forcing,syncError,autoSubmit,submitError,
    markedCount,answeredCount,reload,firstBlank,goToQuestion,displayNum}=session;
  if (loading) return <div className="flex items-center justify-center min-h-screen"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (!data) return <div className="flex items-center justify-center min-h-screen text-muted-foreground"><div className="space-y-3 text-center">
    <p><UiLabel>试卷加载失败，请检查网络后重试。</UiLabel></p>
    <Button onClick={reload}><UiLabel>重新加载</UiLabel></Button>
  </div></div>;

  const deadlineStr = formatClock(remaining ?? 0);
  const danger = remaining !== null && remaining <= 300;
  const exitRule=limit===null ? '退出全屏只锁定，不自动交卷' : '第 '+(limit+1)+' 次退出全屏将自动交卷';
  const watermarkKey = `s${data.student.username}-${data.attempt.id}`;
  return (
    <div data-exam="" className="min-h-dvh bg-muted/50" style={{ pointerEvents: submitting ? 'none' : undefined }}>
      {/* 考生信息水印（防截图分享） */}
      {cfg.watermark!==false && <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden opacity-40" aria-hidden>
        {Array.from({ length: 18 }).map((_, i) => (
          <div key={i} className="absolute whitespace-nowrap select-none text-muted-foreground/15 font-mono text-xs -rotate-[28deg]"
            style={{ left: `${(i * 23) % 100}%`, top: `${(i * 37) % 90}%` }}>
            {data.student.real_name} · {data.student.username} · {watermarkKey}
          </div>
        ))}
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={'b' + i} className="absolute whitespace-nowrap select-none text-muted-foreground/10 font-mono text-[10px] -rotate-[28deg]"
            style={{ left: `${(i * 41 + 9) % 100}%`, top: `${(i * 53 + 4) % 90}%` }}>
            {data.exam.title}
          </div>
        ))}
      </div>}

      {/* 顶部工具条 */}
      <header className={`sticky top-0 z-40 h-14 ${fsState === 'full' ? 'bg-slate-900/95 text-white' : 'bg-card'} border-b flex items-center justify-between px-4 md:px-6 py-2.5`}>
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-5 h-5 text-primary shrink-0" />
          <span className="font-semibold truncate">{data.exam.title}</span>
          <Badge className={`hidden sm:inline-flex ${fsState === 'full' ? 'bg-white/10 text-white' : 'bg-slate-100 text-muted-foreground'}`}>{data.exam.course_name}</Badge>
        </div>
        <div className="flex items-center gap-2">
          {fsState === 'full' ? (
            <span className="hidden md:flex items-center gap-1 text-xs text-emerald-400"><Lock className="w-3.5 h-3.5" /><UiLabel>防作弊锁定 · 禁止退出全屏</UiLabel></span>
          ) : (
            <span className="hidden md:flex items-center gap-1 text-xs text-muted-foreground"><UiLabel>{cfg.fullscreen_locked===false?'个人作答':'请进入全屏'}</UiLabel></span>
          )}
          <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full ${danger ? 'bg-red-50 text-red-600' : fsState === 'full' ? 'bg-white/10 text-white' : 'bg-teal-50 text-teal-700'}`}>
            <Clock className="w-4 h-4" />
            <span className="font-mono text-base font-bold tabular-nums">{deadlineStr}</span>
          </div>
          <Badge className={`hidden sm:inline-flex ${fsState === 'full' ? 'bg-white/10 text-white' : 'bg-accent text-primary'}`}>
            <Eye className="w-3 h-3 mr-1" />{data.student.real_name}
          </Badge>
        </div>
      </header>
      <div className="sticky top-14 z-30 flex min-h-8 flex-wrap items-center justify-end gap-2 border-b bg-card px-4 py-1 text-xs">
        <span className={failed?"mr-auto hidden text-muted-foreground sm:inline":"mr-auto shrink-0 text-muted-foreground"}><UiLabel>已答</UiLabel> {answeredCount}/{data.paper.length} <UiLabel>· 标记</UiLabel> {markedCount}</span>
        <span role="status" className={failed?'text-destructive':'tabular-nums text-muted-foreground'}><UiLabel>{saveState}</UiLabel></span>
        {failed&&<Button variant="outline" size="sm" disabled={submitting||remaining===0} onClick={saveAnswers}><UiLabel>重试保存</UiLabel></Button>}
      </div>

      {cfg.capture_enabled && !autoSubmitted && fsCover!=='greet' && remaining!==0 &&
        <ExamCapture examId={data.exam.id} attemptId={data.attempt.id} onEvent={logEvent}/>}
      {remaining === 0 && (
        <div role="alert" className="fixed inset-x-0 top-14 z-50 bg-red-700 px-4 py-3 text-center text-sm text-white">{submitError?<button onClick={()=>void autoSubmit('exceed')}><UiLabel>交卷未确认，点击重试</UiLabel></button>:'考试时间已到，正在自动交卷…'}</div>
      )}

      <PageFrame className="mx-auto flex max-w-[1440px] flex-col space-y-0 gap-5 px-3 py-4 pb-24 md:px-6 lg:flex-row lg:pb-4 relative z-10">
        {/* 题目区 */}
        <div inert={remaining===0||submitting||autoSubmitted||!!fsCover} className="flex-1 min-w-0 space-y-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /><UiLabel>切屏</UiLabel> {switchCount} <UiLabel>次（超过</UiLabel> {cfg.max_switch ?? 3} <UiLabel>次交卷）</UiLabel>
            {cfg.fullscreen_locked!==false && <span><UiLabel>退出全屏</UiLabel> {feCount} <UiLabel>次 ·</UiLabel> {exitRule}</span>}
            <span className="hidden md:inline-flex items-center gap-1"><Keyboard className="w-3 h-3" /><UiLabel>客观题按 A~D 直接作答</UiLabel></span>
          </div>
          <ExamPaper session={session} data={data}/>
        </div>
        <PaperNavigation session={session}/>
      </PageFrame>
      {fsCover && !autoSubmitted && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="exam-lock-title" className="fixed inset-0 z-[100] grid place-items-center overflow-auto bg-slate-950 px-5 py-8 text-center text-white">
          <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4">
            {fsCover==='greet' ? <Maximize2 className="size-11 text-teal-300"/> : <ShieldAlert className="size-11 text-amber-300"/>}
            <h1 id="exam-lock-title" className="text-2xl font-semibold"><UiLabel>{forcing ? '已超过监考上限' : fsCover==='greet' ? '进入全屏考试环境' : '试卷已锁定'}</UiLabel></h1>
            <p className="text-sm leading-6 text-slate-200">
              <UiLabel>{forcing ? (syncError?'交卷未确认，请检查网络并重试。':'正在自动提交答卷，请保持网络连接。') :
                fsCover==='greet' ? '退出全屏会锁定试卷，锁定期间考试继续计时。' :
                '已退出全屏 '+feCount+' 次。请恢复全屏继续答题，考试仍在计时。'}</UiLabel>
            </p>
            {!forcing && <p className="text-sm text-amber-200">{exitRule}<UiLabel>。切屏超过</UiLabel> {cfg.max_switch??3} <UiLabel>次也会交卷。</UiLabel></p>}
            <p className="font-mono text-lg tabular-nums"><UiLabel>剩余</UiLabel> {deadlineStr}</p>
            {forcing ? syncError && <Button autoFocus onClick={()=>logEvent('heartbeat','info',{})}><UiLabel>重试交卷</UiLabel></Button> :
              <Button autoFocus size="lg" onClick={enterFullscreen} className="mt-2 h-12 rounded-full bg-teal-300 px-8 text-slate-950 hover:bg-teal-200">
                <Maximize2 className="size-5"/><UiLabel>{fsCover==='greet'?'点击开始全屏考试':'返回全屏继续答题'}</UiLabel>
              </Button>}
          </div>
        </div>
      )}

      {/* 交卷确认 / 结果弹窗 */}
      <AlertDialog open={showSubmit && !fsCover} onOpenChange={(o) => !submitting && !autoSubmitted && setShowSubmit(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle><UiLabel>{autoSubmitted ? '提交成功' : '确认交卷？'}</UiLabel></AlertDialogTitle>
            <AlertDialogDescription>
              <UiLabel>{autoSubmitted
                ? '答卷已保存，可以安全离开。系统将自动批改，教师复核并公布后可查看成绩。'
                : `${answeredCount===data.paper.length?"全部题目已作答":"还有 "+(data.paper.length-answeredCount)+" 题未作答"}${markedCount ? `，共标记 ${markedCount} 题` : ''}。确定现在交卷吗？交卷后作答将被锁定并退出全屏。`}</UiLabel>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {firstBlank && !autoSubmitted && remaining!==0 &&
            <Button variant="outline" disabled={submitting} className="min-h-11 justify-start"
              onClick={()=>{setShowSubmit(false);goToQuestion(firstBlank.id);}}>
              <UiLabel>检查第</UiLabel> {displayNum[firstBlank.id]} <UiLabel>题（未答）</UiLabel>
            </Button>}
          <AlertDialogFooter>
            {!autoSubmitted && <AlertDialogCancel disabled={submitting}><UiLabel>继续作答</UiLabel></AlertDialogCancel>}
            {!autoSubmitted && (

              <Button className="bg-primary" onClick={handleSubmit} disabled={submitting}>
                {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}<UiLabel>{submitting ? '提交中…' : '确认交卷'}</UiLabel>
              </Button>

            )}
            {autoSubmitted && (
              <div className="flex gap-2">
                <Button onClick={() => window.location.href = '/student/exams'}><UiLabel>返回考试列表</UiLabel></Button>
              </div>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}