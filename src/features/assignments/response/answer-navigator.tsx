import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { Check, ChevronDown, Grid2X2, Loader2, Save, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { scoreStatus } from '@/features/grading/score-display';
import { QUESTION_TYPE_LABELS } from '@/lib/labels';
import type { AssignmentDetail, Grading, QuestionDetail } from './types';
import type { useSubmission } from './use-submission';

interface Props {
  sections: {key:string;title:string;items:QuestionDetail[]}[];
  detail: AssignmentDetail;
  controls: ReturnType<typeof useSubmission>['controls'];
  locked: boolean;
  answered: Set<number>;
  grades: Map<number,Grading>;
  number: Map<number,number>;
  jump:(id:number)=>void;
}

export function AnswerNavigator({sections,detail,controls,locked,answered,grades,number,jump}:Props) {
  const uiText=useUiText();
  const [open,setOpen]=useState(false);
  const {saving,saved,submitting,submitted,uploads,save,submit}=controls;
  const total=detail.questions.length;
  const report=total===1&&detail.questions[0].question_type==='attachment';
  const busy=saving || submitting || uploads>0;
  const firstBlank=detail.questions.find(q=>!answered.has(q.id));
  function go(id:number) {
    setOpen(false);
    jump(id);
  }
  const progress=<span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
    <span className="hidden sm:inline"><UiLabel>已作答</UiLabel> </span><strong className="text-sm text-primary">{answered.size}</strong> / {total}
  </span>;
  const grid=<div className="space-y-4">
    {sections.map(section=><section key={section.items[0].id}>
      <h3 className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
        {section.title}<span>{section.items.length} <UiLabel>题</UiLabel></span>
      </h3>
      <div className="grid grid-cols-5 gap-2">
        {section.items.map(q=>{
          const grade=grades.get(q.id);
          const status=grade ? scoreStatus(grade.total_score,grade.full_score)
            : answered.has(q.id) ? {tile:'bg-accent text-primary',label:'已作答'} : {tile:'bg-muted text-muted-foreground',label:'未作答'};
          const n=number.get(q.id);
          return <button type="button" key={q.id} aria-label={uiText('第 '+n+' 题，'+status.label)}
            title={uiText((QUESTION_TYPE_LABELS[q.question_type]??q.question_type)+' · '+status.label)}
            onClick={()=>go(q.id)} className={'h-11 rounded-md text-sm font-medium tabular-nums hover:ring-1 hover:ring-primary lg:h-9 '+status.tile}>
            {n}
          </button>;
        })}
      </div>
    </section>)}
    {!locked && firstBlank && <Button variant="ghost" size="sm" className="w-full text-primary" onClick={()=>go(firstBlank.id)}>
      <UiLabel>跳到未答题 · 第</UiLabel> {number.get(firstBlank.id)} <UiLabel>题</UiLabel>
    </Button>}
    {!!grades.size && <div className="flex gap-3 text-xs"><span className="text-primary"><UiLabel>满分</UiLabel></span><span className="text-warning"><UiLabel>部分得分</UiLabel></span><span className="text-error"><UiLabel>零分</UiLabel></span></div>}
  </div>;

  if(report&&locked)return null;
  return <aside className={report?'rounded-xl border bg-card shadow-xs':'sticky top-0 z-10 order-first self-start rounded-xl border bg-card shadow-xs lg:top-4 lg:order-last lg:overflow-hidden'}>
    {!report&&<div className="hidden space-y-3 px-4 pt-4 lg:block">
      <div className="flex items-center justify-between"><h2 className="font-semibold"><UiLabel>答题卡</UiLabel></h2>{progress}</div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-[width]" style={{width:(total ? answered.size/total*100 : 0)+'%'}}/>
      </div>
      <div className="max-h-[max(8rem,calc(100dvh-21rem))] overflow-auto pb-4">{grid}</div>
    </div>}
    <div className={report?'flex flex-wrap items-center justify-end gap-2 p-3':'flex items-center gap-2 p-2 lg:grid lg:p-4 '+(locked?'lg:hidden':'lg:border-t')}>
      {!report&&<button onClick={()=>setOpen(true)} className={'mr-auto flex min-h-11 items-center gap-2 px-1 text-sm font-medium lg:hidden '+(locked?'w-full':'')} aria-expanded={open}>
        <Grid2X2 className="size-4 text-primary"/><UiLabel>答题卡</UiLabel> {progress}
        {locked && <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground"><UiLabel>选择题号</UiLabel><ChevronDown className="size-4"/></span>}
      </button>}
      {!locked && <>
        {!submitted && <Button variant="outline" className="max-lg:h-11 max-sm:px-2" onClick={save} disabled={busy}>
          {saving?<Loader2 className="animate-spin"/>:saved?<Check/>:<Save className="max-sm:hidden"/>}
          <UiLabel>{saving?'保存中…':saved?'已保存':report?'保存草稿':'保存作业'}</UiLabel>
        </Button>}
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button className="max-lg:h-11 max-sm:px-2" disabled={busy||(report&&!!firstBlank)}>
              {submitting?<Loader2 className="animate-spin"/>:<Send className="max-sm:hidden"/>}
              <UiLabel>{uploads>0?'上传中…':submitting?'提交中…':submitted?'重新提交':report?'提交实验报告':'提交作业'}</UiLabel>
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle><UiLabel>{report?'确认提交实验报告？':'确认提交作业？'}</UiLabel></AlertDialogTitle>
              <AlertDialogDescription>
                {report?<UiLabel>提交后，老师可查看你的报告原件。</UiLabel>:<><UiLabel>已作答</UiLabel> {answered.size} / {total} <UiLabel>题。</UiLabel><UiLabel>{firstBlank && '还有 '+(total-answered.size)+' 题未答。'}</UiLabel></>}
                <UiLabel>{detail.allow_resubmit?'成绩公布前可按作业设置重新提交。':'提交后将锁定答卷，无法自行修改。'}</UiLabel>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel><UiLabel>取消</UiLabel></AlertDialogCancel>
              <AlertDialogAction disabled={busy} onClick={submit}><UiLabel>确认提交</UiLabel></AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>}
    </div>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" className="max-h-[80dvh] rounded-t-xl bg-card p-5">
        <SheetTitle><UiLabel>答题卡</UiLabel></SheetTitle>
        <SheetDescription><UiLabel>已作答</UiLabel> {answered.size} / {total} <UiLabel>题，选择题号跳转</UiLabel></SheetDescription>
        {grid}
      </SheetContent>
    </Sheet>
  </aside>;
}
