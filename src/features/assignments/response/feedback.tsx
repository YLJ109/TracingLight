import { Label as UiLabel } from '@/i18n/locale';
import { Users } from 'lucide-react';
import { isObjectiveType } from '@/lib/question-order';
import { formatScore, scoreStatus, ScoreDimensions } from '@/features/grading/score-display';
import type { Grading, QuestionDetail, ReceivedPeerReview } from './types';

export function Feedback({q,grade,peers}:{q:QuestionDetail;grade:Grading;peers:ReceivedPeerReview[]}) {
  const objective=isObjectiveType(q.question_type);
  const status=scoreStatus(grade.total_score,grade.full_score);
  const scores=peers.flatMap(p=>p.total_score==null?[]:[p.total_score]);
  return <section className="space-y-2 border-t pt-3 text-sm">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className={'font-semibold tabular-nums '+status.text}><UiLabel>得分</UiLabel> {formatScore(grade.total_score)} / {formatScore(grade.full_score)}</span>
      <span className="text-xs text-muted-foreground"><UiLabel>{status.label}</UiLabel></span>
      {grade.ai_score!=null && grade.ai_score!==grade.total_score &&
        <span className="text-xs text-muted-foreground"><UiLabel>原始评分</UiLabel> {formatScore(grade.ai_score)} <UiLabel>分</UiLabel></span>}
      {objective && q.answer && <span className="ml-auto text-primary"><UiLabel>正确答案</UiLabel>　{q.answer}</span>}
    </div>
    {grade.teacher_comment&&<div className="space-y-1 rounded-lg bg-muted p-3">
      <p className="text-xs font-medium text-muted-foreground"><UiLabel>教师评语</UiLabel></p>
      <p className="whitespace-pre-wrap break-words">{grade.teacher_comment}</p>
    </div>}
    {!objective && q.answer && <div className="whitespace-pre-wrap rounded-lg bg-muted p-3 leading-6">
      <p className="text-xs font-medium text-muted-foreground"><UiLabel>参考答案</UiLabel></p>{q.answer}
    </div>}
    {!!grade.annotations?.length && (() => {
      const strengths = grade.annotations.filter((a) => a.type === 'strength' || (a as { type?: string }).type === 'highlight');
      const deductions = grade.annotations.filter((a) => a.type !== 'strength' && (a as { type?: string }).type !== 'highlight');
      return <div className="space-y-2 text-sm leading-6">
        {!!strengths.length && <div className="space-y-1 rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5">
          <p className="text-xs font-medium text-emerald-700"><UiLabel>做得好的地方</UiLabel></p>
          {strengths.map((ann, i) => <p key={i} className="text-emerald-900">{ann.comment || ann.content}</p>)}
        </div>}
        {!!deductions.length && <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground"><UiLabel>{objective?'判分依据':'需要改进 / 扣分点'}</UiLabel></p>
          {deductions.map((ann, i) => <p key={i}>
            {ann.comment || ann.content}
            {!!ann.point_deduction && <span className="ml-1 text-xs text-destructive">（<UiLabel>扣</UiLabel> {formatScore(ann.point_deduction)} <UiLabel>分</UiLabel>）</span>}
          </p>)}
        </div>}
      </div>;
    })()}
    {!objective && <ScoreDimensions scores={grade.dimension_scores}/>}
    {!!peers.length && <div className="space-y-2 rounded-lg bg-muted p-3">
      <div className="flex flex-wrap items-center gap-2 font-medium"><Users className="size-4"/><UiLabel>同伴互评</UiLabel>
        <span className="text-xs text-muted-foreground"><UiLabel>仅供参考</UiLabel></span>
        {!!scores.length && <span className="ml-auto text-sm"><UiLabel>平均</UiLabel> {formatScore(scores.reduce((sum,n)=>sum+n,0)/scores.length)} / {grade.full_score}</span>}
      </div>
      {peers.map(peer=><div key={peer.id}>
        <span className="text-xs text-muted-foreground">{peer.reviewer_name}<UiLabel>{peer.total_score!=null && ' · '+formatScore(peer.total_score)+' 分'}</UiLabel></span>
        {peer.comment && <p className="whitespace-pre-wrap">{peer.comment}</p>}
      </div>)}
    </div>}
  </section>;
}
