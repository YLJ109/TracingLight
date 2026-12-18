import { Label as UiLabel, localMessage } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2,ChevronRight,Eye,Loader2 } from 'lucide-react';
import { Card,CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import RichContent from '@/components/rich-content';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';

export interface Review {
    id: number; questionContent: string; student_answer?: string | null; correct_answer?: string | null;
    knowledgePointId: number; knowledgePointName: string; errorType?: string;
    errorAnalysis?: string | null; suggestion?: string | null; reviewStatus?: string;
}
const OUTCOME_LABEL: Record<string, string> = { too_easy: '太简单→掌握', just_right: '刚好', too_hard: '太难→巩固' };

export function DailyReview({curReview,reviewsTotal,reviewsDone,onDone}:{
  curReview?:Review;reviewsTotal:number;reviewsDone:number;onDone:(id:number,outcome:string)=>void;
}){
  const [revealReview,setRevealReview]=useState(false);
  const [reviewBusy,setReviewBusy]=useState('');
  const submitReview = async (outcome: string) => {
    if (!curReview || reviewBusy) return;
    setReviewBusy(outcome);
    try {
      const res = await apiFetch('/api/student/today', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error_book_id: curReview.id, outcome }),
      });
      const d = await res.json();
      if(!res.ok||!d.success){toast.error(localMessage(d.error||'提交失败，请重试'));return;}
      onDone(curReview.id,outcome);
    }catch{toast.error(localMessage('提交失败，请稍后重试'));}
    finally{setReviewBusy('');}
  };
  return (
          <Card id="daily-review" tabIndex={-1} className="min-w-0 scroll-mt-24 overflow-hidden py-0 [overflow-wrap:anywhere]">
            <CardContent className="p-4">
              <div className="-mx-4 -mt-4 mb-3 flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-3">
                <FeatureIcon name="errors" className="size-6"/>
                <h2 className="font-semibold"><UiLabel>到期错题复习</UiLabel></h2>
                {reviewsTotal > 0 && (
                  <>
                    <span className="text-xs text-muted-foreground">·</span>
                    <span className="text-xs text-muted-foreground"><UiLabel>已完成</UiLabel> {reviewsDone}/{reviewsTotal}</span>
                    {reviewsDone < reviewsTotal && (
                      <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden max-w-[200px]">
                        <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${(reviewsDone / reviewsTotal) * 100}%` }} />
                      </div>
                    )}
                  </>
                )}
                <div className="ml-auto">
                  <Link href="/student/errors" className="inline-flex items-center text-xs font-medium text-primary"><UiLabel>去错题本</UiLabel><ChevronRight className="w-3 h-3" /></Link>
                </div>
              </div>

              {reviewsTotal === 0 ? (
                <p className="text-sm text-muted-foreground py-2"><UiLabel>今天没有到期的错题</UiLabel></p>
              ) : reviewsDone >= reviewsTotal ? (
                <div className="flex items-center gap-2 py-2 text-success text-sm font-medium">
                  <CheckCircle2 className="w-4 h-4" /><UiLabel>今日错题复习全部完成！间隔复习已自动排期</UiLabel>
                </div>
              ) : curReview ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span><UiLabel>第</UiLabel> {reviewsDone + 1} / {reviewsTotal} <UiLabel>题 ·</UiLabel> {curReview.knowledgePointName}</span>
                    <span><UiLabel>复习反馈将按遗忘曲线推进下次复习</UiLabel></span>
                  </div>
                  <div className="bg-muted/40 rounded-lg p-3">
                    <RichContent content={curReview.questionContent} className="text-sm text-foreground" />
                  </div>

                  {revealReview ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="p-2.5 rounded bg-muted/40 border">
                        <p className="text-[11px] text-muted-foreground mb-1"><UiLabel>我的答案</UiLabel></p>
                        <RichContent content={curReview.student_answer || '未作答'} className="text-sm text-error" />
                      </div>
                      <div className="p-2.5 rounded bg-muted/40 border">
                        <p className="text-[11px] text-muted-foreground mb-1"><UiLabel>正确答案</UiLabel></p>
                        <RichContent content={curReview.correct_answer || ''} className="text-sm text-success" />
                      </div>
                    </div>
                  ) : (
                    <Button variant="outline" size="sm" className="text-primary max-md:min-h-11"
                      onClick={() => setRevealReview(true)}>
                      <Eye className="w-3.5 h-3.5 mr-1" /><UiLabel>先回忆，再显示答案</UiLabel>
                    </Button>
                  )}

                  {revealReview && curReview.errorAnalysis && (
                    <div className="p-2.5 bg-muted/40 rounded-lg border">
                      <p className="text-[11px] text-primary font-medium mb-1"><UiLabel>解析</UiLabel></p>
                      <p className="text-sm text-foreground">{curReview.errorAnalysis}</p>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {(['too_easy', 'just_right', 'too_hard'] as const).map((o) => (
                      <Button key={o} size="sm" disabled={!!reviewBusy}
                        variant={o === 'just_right' ? 'default' : 'outline'}
                        className="text-xs max-md:min-h-11 max-md:grow"
                        onClick={() => submitReview(o)}>
                        {reviewBusy === o ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}
                        <UiLabel>{OUTCOME_LABEL[o]}</UiLabel>
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
  );
}
