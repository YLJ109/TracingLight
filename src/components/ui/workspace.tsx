import { Label as UiLabel, useUiText } from '@/i18n/locale';
import type { ComponentProps, ReactNode } from 'react';
import { Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Input } from './input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

export function PageFrame({className,...props}:ComponentProps<'div'>) {
  return <div {...props} className={cn('w-full min-w-0 space-y-4',className)}/>;
}

export function Toolbar({children,className}:{children:ReactNode;className?:string}) {
  return <div className={cn('flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-3 shadow-xs sm:px-4',className)}>{children}</div>;
}

export function SearchField({className,placeholder,...props}:ComponentProps<'input'>) {
  const uiText=useUiText();
  return <label className={cn('relative block min-w-0 w-64',className)}>
    <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/>
    <Input type="search" aria-label={uiText(placeholder)} placeholder={uiText(placeholder)} {...props} className="pl-9"/>
  </label>;
}

export function ChoiceField({value,onChange,options,label,className,disabled,container,compact}:{
  value:string;onChange:(value:string)=>void;options:{value:string;label:string}[];
  label:string;className?:string;disabled?:boolean;container?:HTMLElement|null;compact?:boolean;
}) {
  const uiText=useUiText();
  return <Select value={value} onValueChange={onChange} disabled={disabled}>
    <SelectTrigger aria-label={uiText(label)} className={cn('w-40',className)}><SelectValue placeholder={uiText(label)}/></SelectTrigger>
    <SelectContent container={container} position={compact ? "popper" : undefined}
      align={compact ? "start" : undefined} className={compact ? "max-h-[min(16rem,var(--radix-select-content-available-height))]" : undefined}>{options.map(o=><SelectItem key={o.value} value={o.value}><UiLabel>{o.label}</UiLabel></SelectItem>)}</SelectContent>
  </Select>;
}

export function Pager({page,total,size,onChange}:{page:number;total:number;size:number;onChange:(page:number)=>void}) {
  const uiText=useUiText();
  const pages=Math.max(1,Math.ceil(total/size));
  return <nav aria-label={uiText("分页")} className="flex items-center justify-between gap-2 text-sm tabular-nums text-muted-foreground">
    <span><UiLabel>共</UiLabel> {total} <UiLabel>条</UiLabel></span>
    {pages>1 && <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" disabled={page<=1} onClick={()=>onChange(page-1)}><ChevronLeft/><UiLabel>上一页</UiLabel></Button>
      <span>{page} / {pages}</span>
      <Button variant="outline" size="sm" disabled={page>=pages} onClick={()=>onChange(page+1)}><UiLabel>下一页</UiLabel><ChevronRight/></Button>
    </div>}
  </nav>;
}

export function MetricStrip({items}:{items:{label:string;value:ReactNode}[]}) {
  return <dl className="grid min-w-0 grid-cols-2 gap-y-4 rounded-xl border bg-card py-4 shadow-xs md:grid-flow-col md:auto-cols-fr md:grid-cols-none md:divide-x">
    {items.map(item=><div className="min-w-0 px-4" key={item.label}>
      <dt className="truncate text-xs font-medium text-muted-foreground"><UiLabel>{item.label}</UiLabel></dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{item.value}</dd>
    </div>)}
  </dl>;
}

export function HistoryPages({page,more,onChange}:{page:number;more:boolean;onChange:(page:number)=>void}) {
  const uiText=useUiText();
  if(page===1&&!more) return null;
  return <nav aria-label={uiText("历史记录翻页")} className="flex items-center justify-center gap-2 text-sm">
    <Button size="sm" variant="outline" disabled={page===1} onClick={()=>onChange(page-1)}><UiLabel>上一页</UiLabel></Button>
    <span><UiLabel>第</UiLabel> {page} <UiLabel>页</UiLabel></span>
    <Button size="sm" variant="outline" disabled={!more} onClick={()=>onChange(page+1)}><UiLabel>更早记录</UiLabel></Button>
  </nav>;
}
