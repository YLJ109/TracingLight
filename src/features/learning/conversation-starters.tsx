import { Label as UiLabel } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { ArrowUpRight } from 'lucide-react';

const examples=[
  {icon:'light',title:'理解概念',text:'请用一个具体例子解释这个概念，并指出容易混淆的地方。'},
  {icon:'document',title:'梳理资料',text:'请根据我提供的材料提炼重点，并列出需要复习的知识点。'},
  {icon:'practice',title:'检查思路',text:'请帮我检查下面的解题思路，先给提示，让我自己完成。'},
] as const;

export function ConversationStarters({onSelect}:{onSelect:(text:string)=>void}) {
  return <div className="mx-auto flex min-h-full max-w-xl flex-col justify-center gap-3 py-2 sm:py-6">
    <div className="flex flex-col gap-3 max-md:flex-1 max-md:items-center max-md:justify-center max-md:pb-[min(10dvh,4rem)] max-md:text-center">
      <FeatureIcon name="ai" className="mb-1 size-16 md:hidden"/>
      <h2 className="text-[22px] font-semibold tracking-tight md:text-xl"><UiLabel>今天想弄懂什么？</UiLabel></h2>
      <p className="-mt-1 text-sm text-muted-foreground">
        <span className="md:hidden"><UiLabel>问课程难点、传资料，或一起理清解题思路</UiLabel></span>
        <span className="hidden md:inline"><UiLabel>写下课程名和问题，或附上图片、代码和文本。</UiLabel></span>
      </p>
    </div>
    <div className="mt-1 max-md:flex max-md:flex-wrap max-md:justify-center max-md:gap-2 md:divide-y md:rounded-xl md:border md:bg-muted/25">
      {examples.map(({icon,title,text})=><button key={title} onClick={()=>onSelect(text)}
        className="block text-left transition-colors hover:bg-primary/5 max-md:min-h-11 max-md:rounded-full max-md:bg-muted/65 max-md:px-3 max-[360px]:px-1.5 md:w-full md:px-4 md:py-3 md:first:rounded-t-xl md:last:rounded-b-xl">
        <span className="flex items-center gap-1 text-[13px] font-medium md:gap-2 md:text-sm"><FeatureIcon name={icon} className="size-5 shrink-0 md:size-6"/><UiLabel>{title}</UiLabel><ArrowUpRight className="ml-auto hidden size-4 text-muted-foreground md:block group-hover:text-primary"/></span>
        <span className="mt-1 hidden pl-8 text-sm leading-5 text-muted-foreground md:block"><UiLabel>{text}</UiLabel></span>
      </button>)}
    </div>
  </div>;
}
