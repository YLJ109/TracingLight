'use client';

import { Label as UiLabel } from '@/i18n/locale';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, BookMarked, Clock, Eye, FileText, Loader2, Sparkles, Trophy } from 'lucide-react';
import { PageFrame } from '@/components/ui/workspace';
import { Button } from '@/components/ui/button';
import { BackButton } from '@/components/ui/back-button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatDateTime } from '@/lib/date';
import { formatScore } from '@/features/grading/score-display';
import { assignmentSections, hasResponse } from '@/features/assignments/answer-progress';
import { useSubmission } from '@/features/assignments/response/use-submission';
import { QuestionCard } from '@/features/assignments/response/question-card';
import { AnswerNavigator } from '@/features/assignments/response/answer-navigator';
import { Results } from '@/features/assignments/response/results';
import type { Grading } from '@/features/assignments/response/types';
import { ArchivedWorkView } from '@/features/assignments/archived-work';

function jump(id:number) {
  requestAnimationFrame(()=>{
    const card=document.getElementById('qcard-'+id);
    card?.focus({preventScroll:true});
    card?.scrollIntoView({block:'start'});
  });
}

export default function StudentAssignmentDetailPage() {
  const {id}=useParams<{id:string}>();
  const redo=useSearchParams().get('redo')==='true';
  return <AssignmentWorkspace key={id+'-'+redo} assignmentId={id} redo={redo}/>;
}

function AssignmentWorkspace({assignmentId,redo}:{assignmentId:string;redo:boolean}) {
  const router=useRouter();
  const {detail,loading,reload,loadError,activeTab,setActiveTab,redoMode,now,answers,updateAnswer,
    myPeerReviews,monitor,mConfig,controls,onUpload}=useSubmission(assignmentId,redo,jump);
  const {submitting,submitted}=controls;
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <AlertCircle className="w-12 h-12 text-slate-400" />
        <Button onClick={reload}><UiLabel>重试</UiLabel></Button>
        <p className="text-slate-500"><UiLabel>{loadError || '作业不存在'}</UiLabel></p>
        <Button variant="outline" onClick={() => router.back()}><UiLabel>返回</UiLabel></Button>
      </div>
    );
  }

  if(detail.archive)return <PageFrame>
    <header className="flex flex-wrap items-center gap-3">
      <BackButton/>
      <h1 className="flex-1 text-lg font-semibold">{detail.title}</h1>
      {detail.my_score!=null&&<span className="text-sm tabular-nums"><UiLabel>原成绩</UiLabel> {formatScore(detail.my_score)} / {formatScore(detail.total_score)}</span>}
    </header>
    {detail.grades_published ? <ArchivedWorkView archive={detail.archive}/> :
      <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground"><UiLabel>作业已提交，成绩公布后可查看原卷和批语。</UiLabel></p>}
  </PageFrame>;
  const expired = (detail.status === 'closed' && !redoMode && !detail.allow_resubmit) || (!redoMode && !detail.allow_resubmit && Date.parse(detail.end_time) < now);
  const notStarted = Date.parse(detail.start_time) > now;
  const locked = expired || notStarted || (detail.returned && !redoMode) ||
    (submitted && (!detail.allow_resubmit || detail.grades_published));
  const answered = new Set(detail.questions.filter(q=>hasResponse(q.question_type,answers[q.id])).map(q=>q.id));

  const sections=assignmentSections(detail.questions);
  const report=detail.questions.length===1&&detail.questions[0].question_type==='attachment';
  const number=new Map(detail.questions.map((q,i)=>[q.id,i+1]));
  const grades=new Map<number,Grading>();
  const published=detail.grades_published && detail.my_score!==null && !redoMode;
  if (published) {
    for (const answer of detail.answers) {
      if (answer.grading?.status==='completed') grades.set(answer.question_id,answer.grading);
    }
  }

  return <PageFrame>
    <header className="flex flex-wrap items-start gap-3">
      <BackButton/>
      <div className="min-w-0 flex-1">
        <h1 className="break-words text-lg font-semibold leading-8 md:text-xl">{detail.title}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-5 text-muted-foreground md:text-sm">
          <span className="break-words font-medium text-primary">{detail.course?.name}</span>
          <span className="inline-flex items-center gap-1"><Clock className="size-3.5"/>{formatDateTime(detail.start_time)} <UiLabel>开始</UiLabel></span>
          <span>{formatDateTime(detail.end_time)} <UiLabel>截止</UiLabel></span>
          {redoMode?<span className="text-warning"><UiLabel>重做中</UiLabel></span>:expired && !published && <span><UiLabel>已截止</UiLabel></span>}
        </div>
      </div>
      {published && detail.my_score!==null ? <div className="flex flex-wrap items-center gap-3 max-md:w-full max-md:justify-between">
        {detail.my_score<detail.total_score && <Button asChild variant="outline" size="sm">
          <Link href="/student/errors"><BookMarked/><UiLabel>查看错题本</UiLabel></Link>
        </Button>}
        <div className="text-sm tabular-nums text-muted-foreground">
          <strong className="text-2xl font-semibold text-foreground">{formatScore(detail.my_score)}</strong> / {formatScore(detail.total_score)} <UiLabel>分</UiLabel>
        </div>
      </div>:submitted && <span className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground max-md:w-full"><UiLabel>已提交 · 成绩待发布</UiLabel></span>}
    </header>
    {detail.description && <p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{detail.description}</p>}
    {notStarted && <p role="status" className="text-sm text-warning"><UiLabel>作业尚未开始，开放后可作答。</UiLabel></p>}
    {expired && !submitted && !detail.returned && <p role="status" className="text-sm text-warning"><UiLabel>本作业已截止，无法作答或修改。</UiLabel></p>}
      {!locked && (mConfig.disable_copy || mConfig.disable_paste || mConfig.enable_fullscreen || mConfig.disable_devtools) && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-700">
          <Eye className="w-4 h-4 shrink-0" />
          <span><UiLabel>作答过程监督已开启。</UiLabel>
            <UiLabel>{mConfig.disable_copy ? '已禁用复制，' : ''}</UiLabel>
            <UiLabel>{mConfig.disable_paste ? '已禁用粘贴，' : ''}</UiLabel>
            <UiLabel>{mConfig.disable_devtools ? '已禁用开发者工具(F12/右键)，' : ''}</UiLabel>
            {mConfig.enable_fullscreen ? <><button className="underline underline-offset-2 hover:text-amber-900" onClick={() => monitor.requestFullscreen()}><UiLabel>进入全屏</UiLabel></button>，</> : ''}
            <UiLabel>系统将记录作答用时、切屏与粘贴行为供老师复核。</UiLabel>
          </span>
        </div>
      )}
      {detail.returned && !redoMode && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-red-700 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" /> <UiLabel>老师退回了这份作业，请修改后重新提交</UiLabel>
              </p>
              {detail.return_comment && (
                <p className="text-xs text-red-600 mt-1"><UiLabel>退回理由：</UiLabel>{detail.return_comment}</p>
              )}
            </div>
            <Button size="sm" className="bg-red-600 hover:bg-red-700 text-white shrink-0" onClick={() => window.location.href = `/student/assignments/${assignmentId}?redo=true`}>
              <UiLabel>重做作业</UiLabel>
            </Button>
          </div>
        </div>
      )}

    <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-4">
      {published && <TabsList className="grid w-full max-w-md grid-cols-3">
        <TabsTrigger value="questions"><FileText/><UiLabel>{report?'报告':'题目'}</UiLabel></TabsTrigger>
        <TabsTrigger value="result"><Trophy/><UiLabel>批改结果</UiLabel></TabsTrigger>
        <TabsTrigger value="analysis"><Sparkles/><UiLabel>解析</UiLabel></TabsTrigger>
      </TabsList>}
      <TabsContent value="questions" className={'grid min-w-0 items-start gap-4 '+(report?'':'lg:grid-cols-[minmax(0,1fr)_17rem]')}>
        <div className="min-w-0 space-y-5">
          {sections.map(section=><section key={section.items[0].id} className="space-y-3">
            {!report&&<h2 className="flex flex-wrap items-center gap-3 font-semibold">
              {section.title}
              <span className="text-xs font-normal text-muted-foreground">{section.items.length} <UiLabel>题 · 共</UiLabel> {formatScore(section.items.reduce((sum,q)=>sum+q.default_score,0))} <UiLabel>分</UiLabel></span>
            </h2>}
            {section.items.map(q=><QuestionCard key={q.id} q={q} number={number.get(q.id)!}
              grade={grades.get(q.id)} value={answers[q.id]??''}
              disabled={!!locked || submitting || grades.has(q.id)}
              change={value=>updateAnswer(q.id,value)} onUpload={onUpload}
              peers={myPeerReviews.filter(peer=>peer.question_id===q.id)}/>)}
          </section>)}
        </div>
        <AnswerNavigator detail={detail} sections={sections} number={number} answered={answered} grades={grades}
          controls={controls} locked={!!locked} jump={jump}/>
      </TabsContent>
      {published && <Results detail={detail} grades={grades} jump={id=>{setActiveTab('questions');jump(id);}}/>}
    </Tabs>
  </PageFrame>;
}
