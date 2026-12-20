import { Check, X } from 'lucide-react';
import { Label as UiLabel } from '@/i18n/locale';
import type { ArchivedQuestion } from '@/lib/archived-question-parser';

// Word exports contain literal text and sometimes a bare PNG, not Markdown or HTML.
export function ArchiveText({text}:{text:string}) {
  const parts = text.split(/(iVBORw0KGgo[A-Za-z0-9+/]{64,}={0,2})/);
  return <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
    {parts.map((part,i)=>i%2===0 ? part :
      <img key={i} loading="lazy" className="my-2 max-h-80 max-w-full object-contain" alt="原件插图"
        src={'data:image/png;base64,'+part}/>)}
  </span>;
}

function AnswerValue({type,value}:{type:ArchivedQuestion['type'];value:string}) {
  if (!value.trim()) return <span className="text-muted-foreground"><UiLabel>未作答</UiLabel></span>;
  if (type==='judgment') {
    const yes=/^(?:正确|对|√|✓|true)$/i.test(value);
    const no=/^(?:错误|错|×|✗|false)$/i.test(value);
    if (yes||no) return <span className="inline-flex items-center gap-1.5 font-semibold">
      {yes?<Check size={16}/>:<X size={16}/>}<UiLabel>{yes?'正确':'错误'}</UiLabel>
    </span>;
  }
  if (type==='fill_blank') return <ol className="space-y-1">
    {value.split(/\n(?=第[一二三四五六七八九十百\d]+空\s*[：:])/).map((line,i)=>{
      const match=/^(第[一二三四五六七八九十百\d]+空)\s*[：:]\s*/.exec(line);
      return <li key={i} className="flex items-baseline gap-3">
        {match&&<span className="shrink-0 text-xs text-muted-foreground">{match[1]}</span>}
        <ArchiveText text={line.slice(match?.[0].length??0)||'—'}/>
      </li>;
    })}
  </ol>;
  return <ArchiveText text={value}/>;
}

export function ArchivedAnswer({item}:{item:ArchivedQuestion}) {
  const {response,reference,type,comment}=item;
  const long=type==='short_answer';
  return <div className="space-y-3 border-t pt-3 text-sm leading-6" data-answer-type={type}>
    <div className={reference?'grid min-w-0 gap-3 md:grid-cols-2':''}>
      <section className={'min-w-0 rounded-lg bg-muted/60 px-4 py-3 '+(long?'space-y-2':'')}>
        <h3 className="mb-1 text-xs font-medium text-muted-foreground"><UiLabel>学生作答</UiLabel></h3>
        <AnswerValue type={type} value={response}/>
      </section>
      {reference&&<section className={'min-w-0 rounded-lg bg-accent/50 px-4 py-3 '+(long?'space-y-2':'')}>
        <h3 className="mb-1 text-xs font-medium text-primary"><UiLabel>参考答案</UiLabel></h3>
        <AnswerValue type={type} value={reference}/>
      </section>}
    </div>
    {comment&&<section className="min-w-0 border-l-2 border-primary/40 px-3">
      <h3 className="mb-1 text-xs font-medium text-primary"><UiLabel>教师批语</UiLabel></h3>
      <ArchiveText text={comment}/>
    </section>}
  </div>;
}
