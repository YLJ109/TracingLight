import { Label as UiLabel, useUiText } from '@/i18n/locale';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ChoiceField, SearchField, Toolbar } from '@/components/ui/workspace';

interface Filter {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}

export function AssignmentFilters({ query, onQuery, course, status, onReset, children, embedded }: {
  query: string;
  onQuery: (query: string) => void;
  course: Filter;
  status: Filter;
  onReset: () => void;
  children: ReactNode;
  embedded?: boolean;
}) {
  const uiText=useUiText();
  const select = 'min-w-0 max-md:w-full max-md:min-h-11 max-md:px-2 [&_[data-slot=select-value]]:truncate';
  return <Toolbar className={embedded ? 'rounded-none border-0 border-b' : undefined}>
    <div className="flex w-full items-center gap-2 md:contents">
      <SearchField className="max-md:flex-1 max-md:[&_input]:h-11" placeholder={uiText("搜索作业或课程")}
        value={query} onChange={e => onQuery(e.target.value)} />
      <Button className="max-md:h-11 md:order-1" variant="ghost" onClick={onReset}><UiLabel>重置</UiLabel></Button>
    </div>
    <div className="grid w-full grid-cols-2 gap-2 md:contents">
      <ChoiceField label={uiText("课程")} className={select} {...course} />
      <ChoiceField label={uiText("状态")} className={select} {...status} />
    </div>
    <div className="flex w-full items-center gap-2 md:order-2 md:ml-auto md:w-auto max-md:[&>[data-slot=button]]:h-11">
      {children}
    </div>
  </Toolbar>;
}
