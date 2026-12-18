import { Label as UiLabel } from '@/i18n/locale';
import { Button } from '@/components/ui/button';
import { PracticeQuestion } from '@/components/practice-question';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';
import type { usePractice } from './use-practice';

export function PracticeDialog({practice,setPractice,startPractice,submitPractice,close}:ReturnType<typeof usePractice>) {
  if(!practice)return null;
  const {source,questions,step,answers,submitting,result}=practice;
  const q=questions[step];
  const last=step===questions.length-1;
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogContent showCloseButton={!submitting} className="flex max-h-[88dvh] flex-col gap-4 overflow-hidden sm:max-w-xl">
      <div className="space-y-1.5 pr-6">
        <DialogTitle><UiLabel>即时练习</UiLabel></DialogTitle>
        <DialogDescription className="truncate"><UiLabel>{source.knowledge_point_name || '举一反三'}</UiLabel></DialogDescription>
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto [overflow-wrap:anywhere]">
        {practice.loading && <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm"><Loader2 className="size-4 animate-spin"/><UiLabel>正在生成练习…</UiLabel></p>}
        {practice.error && <p role="alert" className="text-sm text-destructive"><UiLabel>{practice.error}</UiLabel></p>}
        {!result && q && <fieldset className="min-w-0 space-y-3" disabled={submitting}>
          <PracticeQuestion q={q} step={step} count={questions.length} answer={answers[q.index]||''}
            onAnswer={value=>setPractice({...practice,answers:{...answers,[q.index]:value}})}/>
        </fieldset>}
            {practice.result && (
              <div className="space-y-3">
                <div className="rounded-xl bg-teal-50 p-4 text-center">
                  <p className="text-2xl font-bold text-teal-700">{practice.result.correct_count}/{practice.result.total} <UiLabel>正确</UiLabel></p>
                  <p className="text-xs text-teal-600 mt-1"><UiLabel>本次得分率</UiLabel> {practice.result.score_percent}%</p>
                </div>
                {practice.result.results.map((r) => (
                  <div key={r.index} className={`rounded-xl border p-3 text-sm ${r.is_correct ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'}`}>
                    <p className="font-medium">
                      {r.is_correct ? '✓' : '✗'} <UiLabel>第</UiLabel> {r.index + 1} <UiLabel>题 ·</UiLabel> {r.total_score}/{r.full_score} <UiLabel>分</UiLabel>
                    </p>
                    <p className="text-xs mt-1 text-slate-600"><UiLabel>正确答案：</UiLabel>{r.correct_answer}</p>
                    <p className="text-xs mt-1 text-slate-500"><UiLabel>解析：</UiLabel>{r.analysis}</p>
                  </div>
                ))}

            </div>)}
      </div>
      {result?<Button onClick={close}><UiLabel>完成</UiLabel></Button>:q?
        <div className="flex gap-2">
          {step>0 && <Button disabled={submitting} variant="outline" className="flex-1"
            onClick={()=>setPractice({...practice,step:step-1,error:''})}><UiLabel>上一题</UiLabel></Button>}
          <Button className="flex-1" disabled={submitting || !answers[q.index]?.trim()}
            onClick={()=>last?submitPractice():setPractice({...practice,step:step+1,error:''})}>
            <UiLabel>{submitting?'提交中…':last?'提交练习':'下一题'}</UiLabel>
          </Button>
        </div>
        :practice.error && <Button onClick={()=>startPractice(source)}><UiLabel>重新生成</UiLabel></Button>}
    </DialogContent>
  </Dialog>;
}
