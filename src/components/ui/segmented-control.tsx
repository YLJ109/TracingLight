import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { cn } from '@/lib/utils';

export function SegmentedControl<T extends string|number|boolean>({label,options,value,onChange,className}:{
  label:string;options:readonly {value:T;label:string}[];value:T;onChange:(v:T)=>void;className?:string;
}) {
  const uiText=useUiText();
  return <div role="group" aria-label={uiText(label)} className={cn('inline-flex items-center gap-1 rounded-lg bg-muted p-1',className)}>
    {options.map(o=><button type="button" key={String(o.value)} aria-pressed={value===o.value}
      className="h-8 flex-1 whitespace-nowrap rounded-md px-3 text-sm text-muted-foreground hover:text-foreground aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-primary aria-pressed:shadow-xs"
      onClick={()=>onChange(o.value)}><UiLabel>{o.label}</UiLabel></button>)}
  </div>;
}
