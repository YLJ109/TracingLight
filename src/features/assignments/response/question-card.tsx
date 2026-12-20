import RichContent from '@/components/rich-content';
import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { CheckCircle2, XCircle } from 'lucide-react';
import RichAnswer from '@/components/rich-answer';
import RichContentView from '@/components/rich-content-view';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { QUESTION_TYPE_LABELS, DIFFICULTY_LABELS } from '@/lib/labels';
import { isObjectiveType } from '@/lib/question-order';
import { htmlToPlainText } from '@/lib/rich-text';
import { AttachmentAnswerEditor, AttachmentGuides, AttachmentReadView, getQuestionTemplate, getQuestionTemplateFiles } from '../attachment-answer';
import { questionOptions } from '../question-options';
import { Feedback } from './feedback';
import type { Grading, QuestionDetail, ReceivedPeerReview } from './types';

interface EditorProps {
  q: QuestionDetail;
  value: string;
  grade?: Grading | null;
  disabled: boolean;
  change: (value:string)=>void;
  onUpload: (delta:number)=>void;
}

function Choices({q,value,grade,disabled,change}: EditorProps) {
  const uiText=useUiText();
  const judgment=q.question_type==='judgment';
  const multi=q.question_type==='multi_choice' || q.question_type==='multiple_choice';
  const items=judgment ? ['正确','错误'].map(key=>({key,text:key})) : questionOptions(q.options);
  const selected=multi ? value.split(',').filter(Boolean) : [value];
  const correct=multi ? q.answer?.toUpperCase().match(/[A-Z]/g) ?? [] : [q.answer];
  const limit=multi && q.max_select!=null && selected.length>=q.max_select;
  return <fieldset className="relative min-w-0">
    <legend className="sr-only">{q.content}</legend>
    {multi && (q.min_select!=null || q.max_select!=null) && <p className="mb-2 text-xs text-muted-foreground">
      <UiLabel>{q.min_select!=null && '至少选择 '+q.min_select+' 项　'}</UiLabel><UiLabel>{q.max_select!=null && '最多选择 '+q.max_select+' 项'}</UiLabel>
    </p>}
    <div className={judgment?'flex flex-wrap gap-2':'grid gap-2 sm:grid-cols-2'}>
      {items.map(({key,text})=>{
        const checked=selected.includes(key);
        const right=!!grade && correct.includes(key);
        const unavailable=disabled || (!checked && limit);
        const tone=right ? 'border-primary/50 bg-accent text-primary'
          : checked && grade ? 'border-error/30 bg-error/5 text-error'
          : checked ? 'border-primary bg-primary/5' : unavailable ? 'border-border' : 'hover:border-primary/50';
        return <label key={key} className={`flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg border px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-ring/30 sm:min-h-10 ${tone} ${unavailable?'':'cursor-pointer'}`}>
          <input type={multi?'checkbox':'radio'} className="size-4 shrink-0 accent-primary"
            name={'q-'+q.id} value={key} checked={checked} disabled={unavailable}
            onChange={e=>change(!multi ? key : e.target.checked ? [...selected,key].join(',') : selected.filter(k=>k!==key).join(','))}/>
          {!judgment && <span className="font-semibold">{key}</span>}
          <span className="min-w-0 whitespace-pre-wrap break-words"><UiLabel>{text}</UiLabel></span>
          {right ? <CheckCircle2 className="ml-auto size-4 shrink-0" aria-label={uiText("正确选项")}/> :
            grade && checked ? <XCircle className="ml-auto size-4 shrink-0" aria-label={uiText("答错")}/> : null}
        </label>;
      })}
    </div>
  </fieldset>;
}

function ResponseEditor(props: EditorProps) {
  const uiText=useUiText();
  const {q,grade,value,disabled,change,onUpload}=props;
  if (q.question_type==='attachment') return disabled
    ? <><AttachmentGuides files={getQuestionTemplateFiles(q)}/><AttachmentReadView value={value}/></>
    : <AttachmentAnswerEditor value={value} template={getQuestionTemplate(q)} templateFiles={getQuestionTemplateFiles(q)} disabled={disabled} onChange={change} onUpload={onUpload}/>;
  if (q.question_type==='judgment' || (isObjectiveType(q.question_type) && questionOptions(q.options).length)) {
    return <Choices {...props}/>;
  }
  if (grade) return <div className="space-y-1 rounded-lg bg-muted p-3 text-sm">
    <p className="text-xs text-muted-foreground"><UiLabel>你的作答</UiLabel></p>
    <RichContentView content={value || '未作答'}/>
  </div>;
  if (isObjectiveType(q.question_type)) return <Input aria-label={uiText("填写答案")} placeholder={uiText("请输入你的答案")}
    value={value} onChange={e=>change(e.target.value)} disabled={disabled}/>;
  const length=htmlToPlainText(value).length;
  return <>
    <RichAnswer readOnly={disabled} value={value} onChange={change} placeholder={uiText("在此作答，支持公式、代码块、表格与图片")}/>
    {(q.min_chars!=null || q.max_chars!=null) && <p className={`text-xs ${q.max_chars!=null && length>q.max_chars?'text-error':'text-muted-foreground'}`}>
      <UiLabel>已写</UiLabel> {length} <UiLabel>字</UiLabel><UiLabel>{q.min_chars!=null && ' · 最少 '+q.min_chars+' 字'}</UiLabel><UiLabel>{q.max_chars!=null && ' · 最多 '+q.max_chars+' 字'}</UiLabel>
    </p>}
  </>;
}

export function QuestionCard({number,peers,...props}: EditorProps & {number:number;peers:ReceivedPeerReview[]}) {
  const {q,grade}=props;
  return <Card id={'qcard-'+q.id} tabIndex={-1} aria-labelledby={'prompt-'+q.id}
    className="min-w-0 scroll-mt-20 scroll-mb-24 lg:scroll-mt-4 focus-visible:ring-2 focus-visible:ring-primary/50">
    <CardContent className="space-y-3 break-words">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
        {q.question_type!=='attachment'&&<span className="flex size-7 items-center justify-center rounded-md bg-accent text-sm font-semibold tabular-nums text-primary">{number}</span>}
        <strong className="text-sm font-medium text-foreground"><UiLabel>{q.question_type==='attachment'?'实验要求':QUESTION_TYPE_LABELS[q.question_type] ?? q.question_type}</UiLabel></strong>
        {q.question_type!=='attachment'&&<span><UiLabel>{DIFFICULTY_LABELS[q.difficulty] ?? q.difficulty}</UiLabel></span>}
        {q.knowledge_point && <span className="min-w-0 max-w-[40%] truncate border-l pl-3" title={q.knowledge_point.name}>{q.knowledge_point.name}</span>}
        <span className="ml-auto font-medium tabular-nums">{grade?.full_score??q.default_score}<UiLabel>分</UiLabel></span>
      </header>
      <div id={'prompt-'+q.id}><RichContent content={q.content} className="text-[15px] font-medium leading-6" /></div>
      <ResponseEditor {...props}/>
      {grade && <Feedback q={q} grade={grade} peers={peers}/>}
    </CardContent>
  </Card>;
}
