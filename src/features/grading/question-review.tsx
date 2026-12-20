import RichContent from '@/components/rich-content';
import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import RichContentView from '@/components/rich-content-view';
import { isObjectiveType } from '@/lib/objective-grading';
import { Sparkles } from 'lucide-react';
import { QUESTION_TYPE_LABELS } from '@/lib/labels';
import { questionOptions } from '@/features/assignments/question-options';
import { AttachmentReadView } from '@/features/assignments/attachment-answer';
import { formatScore, scoreStatus, ScoreDimensions } from './score-display';
import type { ArchivedQuestion } from '@/lib/archived-question-parser';
import { ArchiveText, ArchivedAnswer } from './archived-answer';
export interface QuestionDetail {
  question: {
    id: number;
    content: string;
    question_type: string;
    options: unknown;
    answer: string;
    default_score: number;
    knowledge_point: { name: string } | null;
  };
  answer: {
    id: number;
    student_answer: string;
    is_submitted: boolean;
  } | null;
  grading: {
    id: number;
    total_score: number;
    full_score: number;
    dimension_scores: Record<string, number>;
    annotations: Array<{ content: string; type: string; comment: string; point_deduction: number }>;
    status: string;
    teacher_override_score: number | null;
    teacher_override_comment: string | null;
    pending_review?: {score:number|null;comment:string|null} | null;
    ai_generated_probability: number | null;
  } | null;
}

export function QuestionReview({detail,idx,archive}:{detail:QuestionDetail;idx:number;archive?:ArchivedQuestion}) {
  const uiText=useUiText();
  const q = detail.question;
  const a = detail.answer;
  const g = detail.grading;

  const grade=g?.status==='completed' ? g : null;
  const isGraded=!!grade;
  const score=grade?.teacher_override_score ?? grade?.total_score ?? 0;
  const mark=grade ? scoreStatus(score,grade.full_score) : null;
  const options=q.question_type==='attachment'?[]:questionOptions(q.options);
  const selection=archive ? a?.student_answer.trim().toUpperCase().replace(/[\s,，、;；]/g,'') : '';
  const selected=selection && /^[A-H]+$/.test(selection) ? new Set(selection) : null;
  const objective=isObjectiveType(q.question_type);

  return (
    <Card className="min-w-0 break-words">
      <CardContent className="space-y-4">
        <header className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex size-7 items-center justify-center rounded-md bg-accent font-semibold tabular-nums text-primary">{idx+1}</span>
          <span className="font-medium"><UiLabel>{QUESTION_TYPE_LABELS[q.question_type] ?? q.question_type}</UiLabel></span>
          {q.knowledge_point && <span className="min-w-0 max-w-52 truncate border-l pl-2 text-xs text-muted-foreground"
            title={q.knowledge_point.name}>{q.knowledge_point.name}</span>}
              {(() => {
                const aiProb = g?.ai_generated_probability;
                if (!isGraded || typeof aiProb !== 'number' || aiProb == null || objective) return null;
                const pct = Math.round(aiProb * 100);
                const high = pct >= 70;
                const mid = pct >= 40;
                return (
                  <Badge
                    className={`text-xs ${high ? 'bg-red-50 text-red-700 border-red-200' : mid ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}
                    title={uiText("该题由 AI 评估的学生作答疑似 AI 生成概率，仅供复核参考，不作定论")}
                  >
                    <Sparkles className="w-3 h-3 mr-1" />
                    <UiLabel>AI疑似</UiLabel> {pct}%
                  </Badge>
                );
              })()}

          <span className="ml-auto inline-flex items-center gap-2 whitespace-nowrap tabular-nums">
            {archive ? archive.score!=null && <span><UiLabel>原得分</UiLabel> <strong>{formatScore(archive.score)}</strong></span> : grade && mark ? <>
              <span className={'rounded px-2 py-1 text-xs '+mark.tile}><UiLabel>{mark.label}</UiLabel></span>
              <strong className="text-lg">{formatScore(score)}</strong>
              <span className="text-muted-foreground">/ {formatScore(grade.full_score)}</span>
            </> : <span className="text-muted-foreground"><UiLabel>待批 ·</UiLabel> {q.default_score} <UiLabel>分</UiLabel></span>}
          </span>
        </header>
        {archive ? <div className="text-[15px] font-medium leading-6"><ArchiveText text={q.content}/></div>
          : <RichContent content={q.content} className="text-[15px] font-medium leading-6" />}
        {!!options.length && <ul className="grid gap-2 sm:grid-cols-2">
          {options.map(({key,text})=><li key={key} className={'flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm '+(selected?.has(key)?'border-primary/50 bg-accent':'')}>
            <span className={selected?.has(key)?'font-semibold text-primary':'font-semibold text-muted-foreground'}>{key}</span>
            <span className="min-w-0 whitespace-pre-wrap">{archive ? <ArchiveText text={text}/> : <UiLabel>{text}</UiLabel>}</span>
          </li>)}
        </ul>}
        {archive ? <ArchivedAnswer item={archive}/> : <section className="min-w-0 space-y-2 border-t pt-4">
          <h3 className="text-xs font-medium text-muted-foreground"><UiLabel>学生作答</UiLabel></h3>
          {q.question_type==='attachment' ? <AttachmentReadView value={a?.student_answer || ''}/> :
            <div className="rounded-lg bg-muted p-3 text-sm font-medium"><RichContentView content={a?.student_answer || '未作答'}/></div>}
        </section>}
        {!!grade?.annotations?.length && <section className="space-y-2 border-t pt-3 text-sm">
          <h3 className="font-medium"><UiLabel>{objective?'判分依据':'AI 批改详情'}</UiLabel></h3>
          {grade.annotations.map((ann,i)=><div key={i} className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              {ann.content && <p className="text-xs text-muted-foreground">{ann.content}</p>}
              {ann.comment && <p className="mt-1 whitespace-pre-wrap">{ann.comment}</p>}
            </div>
            {ann.point_deduction>0 && <span className="shrink-0 text-xs font-medium text-error"><UiLabel>扣</UiLabel> {formatScore(ann.point_deduction)} <UiLabel>分</UiLabel></span>}
          </div>)}
        </section>}
        {!archive && !objective && <ScoreDimensions scores={grade?.dimension_scores}/>}
      </CardContent>
    </Card>
  );
}
