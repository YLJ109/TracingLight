import { Label as UiLabel } from '@/i18n/locale';
import { questionOptions } from '@/features/assignments/question-options';
import type { Candidate } from './questions';

export function Solution({question:q}:{question:Candidate}) {
  const options=questionOptions(q.options);
  return <div className="space-y-3 whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">
    {options.length>0&&<ol className="grid gap-2 sm:grid-cols-2">
      {options.map(({key,text},index)=><li key={index} className="flex gap-2 rounded-lg border bg-card px-3 py-2">
        <span className="font-medium text-muted-foreground">{key}.</span><UiLabel>{text}</UiLabel>
      </li>)}
    </ol>}
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-lg bg-muted/60 p-3">
      <dt className="text-muted-foreground"><UiLabel>答案</UiLabel></dt><dd className="font-semibold text-primary">{q.answer || <UiLabel>未填写</UiLabel>}</dd>
      {q.analysis&&<><dt className="text-muted-foreground"><UiLabel>解析</UiLabel></dt><dd>{q.analysis}</dd></>}
    </dl>
  </div>;
}
