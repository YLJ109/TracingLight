import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { taskAction, taskSurface } from './student-task-styles';
import { cn } from '@/lib/utils';
import { FeatureIcon } from '@/components/ui/feature-icon';
import RichContent from '@/components/rich-content';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CheckCircle2, Sparkles, Loader2, Brain, ChevronUp, Dumbbell, Eye } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { ErrorAnalysisResult as AIAnalysisResult } from '@/lib/ai/contracts';
import { questionOptions } from '@/features/assignments/question-options';
import { ERROR_TYPE_LABELS as errorTypeLabels, QUESTION_TYPE_LABELS as questionTypeLabels } from '@/lib/labels';

export const isDue = (err:ErrorItem) => err.review_status!=='mastered' && err.due;

export interface ErrorItem {
  id: number;
  question_id: number|null;
  knowledge_point_id: number;
  assignment_id: number;
  student_answer: string;
  correct_answer: string;
  error_type: string;
  error_analysis: string;
  review_status: string;
  due:boolean;
  next_review_at: string | null;
  review_count: number;
  created_at: string;
  question_content: string;
  question_type: string;
  question_options: unknown;
  knowledge_point_name: string;
  course_name: string;
  course_id: number | null;
  assignment_title: string;   // 来源作业名
  question_no: number | null; // 在该作业中的题号（第几题）
  aiAnalysis: AIAnalysisResult | null;
}


interface Props {
  err:ErrorItem; practiceMode:boolean; cached:boolean; updating:boolean;
  analyzingId:number|null; expandedId:number|null; revealedId:number|null;
  setRevealedId:(id:number)=>void; setExpandedId:(id:number|null)=>void;
  handleAIAnalysis:(id:number)=>void; startPractice:(err:ErrorItem)=>void;
  updateReview:(id:number,status:'reviewing'|'mastered')=>void;
}

export function ErrorCard({err,practiceMode,cached,updating,analyzingId,expandedId,revealedId,
  setRevealedId,setExpandedId,handleAIAnalysis,startPractice,updateReview}:Props) {
  const uiText=useUiText();
  const router=useRouter();
  const options=questionOptions(err.question_options);
  return (
    <Card className={cn(taskSurface,"min-w-0 overflow-hidden py-0 [overflow-wrap:anywhere]")}>
      <CardContent className="p-4 sm:p-5">
        <header className="mb-4 flex items-center gap-3">
          <FeatureIcon name={err.review_status==='mastered'?'check':'errors'} className="size-10 shrink-0 sm:size-11"/>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold leading-6">{err.knowledge_point_name || err.course_name}</h3>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground sm:text-[13px]">
              <UiLabel>{[err.knowledge_point_name && err.course_name,err.assignment_title,
                err.question_no!=null && '第 '+err.question_no+' 题',questionTypeLabels[err.question_type] || '其他题型'].filter(Boolean).join(' · ')}</UiLabel>
            </p>
          </div>
          <div className="flex max-w-24 flex-col items-end gap-1 text-xs">
            <Badge className="whitespace-normal rounded-full border-0 bg-warning/10 px-2 text-warning"><UiLabel>{errorTypeLabels[err.error_type] || '其他错误'}</UiLabel></Badge>
            {isDue(err) && <span className="font-medium text-warning"><UiLabel>已到复习时间</UiLabel></span>}
            {err.review_status==='mastered' && <span className="font-medium text-success"><UiLabel>已掌握</UiLabel></span>}
          </div>
        </header>
        <div className="mb-3">
          <RichContent content={err.question_content} className="text-sm font-medium leading-6 text-foreground" />
          {options.length>0 && <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {options.map(({key,text},i)=><div key={i} className="flex min-w-0 gap-2 rounded-xl bg-muted/45 px-3 py-2 text-sm">
              <span className="font-medium text-muted-foreground">{key}.</span><span><UiLabel>{text}</UiLabel></span>
            </div>)}
          </div>}
        </div>

        {/* 自测模式：先回忆后核对，隐藏答案/解析 */}
        {practiceMode && revealedId !== err.id ? (
          <div className="flex flex-col items-center gap-2 py-4 rounded-xl bg-muted/40">
            <p className="text-xs text-muted-foreground"><UiLabel>先独立作答，再核对答案</UiLabel></p>
            <Button variant="outline" size="sm" className={taskAction} onClick={() => setRevealedId(err.id)}>
              <Eye className="size-3.5" /> <UiLabel>显示答案与解析</UiLabel>
            </Button>
          </div>
        ) : (
          <>
        {/* Answer comparison */}
        <div className="mb-3 grid gap-3 rounded-xl bg-muted/50 p-3 sm:grid-cols-2">
          <div className="min-w-0 break-all">
            <p className="mb-1 text-xs text-muted-foreground"><UiLabel>我的答案</UiLabel></p>
            <RichContent content={err.student_answer || '未作答'} className="text-sm font-medium text-error"/>
          </div>
          <div className="min-w-0 break-all sm:border-l sm:pl-4">
            <p className="mb-1 text-xs text-muted-foreground"><UiLabel>正确答案</UiLabel></p>
            <RichContent content={err.correct_answer} className="text-sm font-medium text-primary"/>
          </div>
        </div>

        {/* Analysis */}
        {err.error_analysis && (
          <p className="break-all text-sm leading-6 text-muted-foreground">{err.error_analysis}</p>
        )}
          </>
        )}

        {/* AI Expanded */}
        {(!practiceMode || revealedId===err.id) && expandedId === err.id && err.aiAnalysis && (
          <div className="mt-3 space-y-3 border-t pt-3">
            {err.aiAnalysis.knowledge_explanation && (
              <div className="p-3 bg-muted rounded-lg">
                <p className="text-xs text-foreground font-medium mb-1"><UiLabel>知识点回顾：</UiLabel></p>
                <p className="text-sm text-foreground">{err.aiAnalysis.knowledge_explanation}</p>
              </div>
            )}
            {err.aiAnalysis.learning_suggestion && (
              <div className="p-3 bg-accent rounded-lg">
                <p className="text-xs text-primary font-medium mb-1"><UiLabel>学习建议：</UiLabel></p>
                <p className="text-sm text-primary">{err.aiAnalysis.learning_suggestion}</p>
              </div>
            )}
            {err.aiAnalysis.similar_questions && err.aiAnalysis.similar_questions.length > 0 && (
              <div className="p-3 bg-muted rounded-lg">
                <p className="text-xs text-foreground font-medium mb-2"><UiLabel>举一反三：</UiLabel></p>
                {err.aiAnalysis.similar_questions.map((sq, si) => (
                  <div key={si} className="mb-2 last:mb-0 p-2 bg-card rounded border border-border">
                    <p className="text-sm text-foreground">{sq.content}</p>
                    {sq.options?.map(option=><p key={option} className="mt-1 text-sm">{option}</p>)}
                    <p className="text-xs text-success mt-1"><UiLabel>答案：</UiLabel>{sq.answer}</p>
                    {sq.analysis && <p className="text-xs text-muted-foreground mt-0.5">{sq.analysis}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {(!practiceMode || revealedId===err.id) &&
          <div className="mt-3 flex flex-wrap items-center gap-2 pt-1 [&_button]:rounded-full max-md:[&_button]:min-h-11 max-md:[&_button]:grow max-md:[&_button]:px-2 max-md:[&_button]:text-xs">
            {err.question_id && (err.aiAnalysis ? (
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={expandedId===err.id}
                className="bg-primary/5 text-primary"
                onClick={() => setExpandedId(expandedId === err.id ? null : err.id)}
              >
                {expandedId === err.id ? <><ChevronUp className="size-3.5" /><UiLabel>收起解析</UiLabel></> : <><Sparkles className="size-3.5" /><UiLabel>查看 AI 解析</UiLabel></>}
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="bg-primary/5 text-primary"
                disabled={analyzingId !== null}
                onClick={() => handleAIAnalysis(err.id)}
              >
                {analyzingId === err.id ? (
                  <><Loader2 className="size-3.5 animate-spin" /> <UiLabel>解析中...</UiLabel></>
                ) : (
                  <><Sparkles className="size-3.5" /> <UiLabel>AI 深度解析</UiLabel></>
                )}
              </Button>
            ))}
            <Button variant="ghost" size="sm" title={uiText("在知识图谱中定位该知识点")}
              onClick={() => router.push(`/student/knowledge-graph?focus_kp=${err.knowledge_point_id}&course_id=${err.course_id ?? ''}`)}>
              <Brain className="size-3.5" /> <UiLabel>图谱定位</UiLabel>
            </Button>
            <Button size="sm" variant="secondary" onClick={() => startPractice(err)} title={uiText(cached ? '已生成，可直接查看，不会重复出题' : 'AI 生成变式题')}>
              <Dumbbell className="size-3.5" /> <UiLabel>{cached ? '查看练习' : '举一反三'}</UiLabel>
            </Button>
            <span className="hidden md:block md:flex-1"/>
            {err.review_status !== 'mastered' && isDue(err) && (
              <Button size="sm" className={taskAction} disabled={updating} onClick={() => updateReview(err.id,'reviewing')}>
                <CheckCircle2 className="size-3.5" /> <UiLabel>{err.review_count > 0 ? '完成复习（第' + ((err.review_count || 0) + 1) + '次）' : '完成复习'}</UiLabel>
              </Button>
            )}
            {err.review_status !== 'mastered' && !isDue(err) && err.next_review_at && (
              <span className="text-xs text-muted-foreground px-1"><UiLabel>下次复习：</UiLabel>{err.next_review_at.slice(5, 10)}</span>
            )}
            {err.review_status !== 'mastered' && (
              <Button size="sm" variant="secondary" className={isDue(err)?undefined:taskAction} disabled={updating} onClick={() => updateReview(err.id,'mastered')}>
                <CheckCircle2 className="size-3.5" /> <UiLabel>标记掌握</UiLabel>
              </Button>
            )}
          </div>
        }
      </CardContent>
    </Card>
  );

}
