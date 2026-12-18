import { Label as UiLabel } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useRef } from 'react';
import Link from 'next/link';
import { BookOpen, LocateFixed, Sparkles, Route } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import type { APINode } from '@/lib/knowledge-tree';
import { classifyMastery } from '@/lib/domain';

const guidance = {
  mastered: '已熟练掌握，建议定期回顾。',
  basic: '回顾错题解析，巩固易错环节。',
  weak: '建议重读相关章节，再完成对应练习。',
  unlearned: '从基础概念开始，结合示例学习。',
};

export function KnowledgeDetails({node, close, focus, container, dark, path, courseName}: {
  node: APINode;
  close: ()=>void;
  focus: ()=>void;
  path?: ()=>void;
  courseName?: string;
  container?: HTMLElement | null;
  dark: boolean;
}) {
  const title=useRef<HTMLHeadingElement>(null);
  const m=node.mastery_detail;
  const level=classifyMastery(m?.avg);
  return <Sheet open onOpenChange={open=>{if (!open) close();}}>
    <SheetContent container={container} onOpenAutoFocus={event=>{event.preventDefault();title.current?.focus();}} className={`w-[min(92vw,380px)] gap-6 bg-card p-5 text-foreground ${dark?'dark':''}`}>
      <SheetTitle ref={title} tabIndex={-1} className="flex items-center gap-2 pr-8 text-base outline-none"><FeatureIcon name="graph" className="size-6"/><UiLabel>知识点详情</UiLabel></SheetTitle>
      <div>
        <h3 className="break-words text-xl font-semibold">{node.name}</h3>
        <SheetDescription className="mt-2 leading-6">{node.description || guidance[level]}</SheetDescription>
      </div>
      {m && <>
        <section className="space-y-3 rounded-xl border p-4">
          <div className="flex items-baseline gap-2">
            <span className="mr-auto text-sm font-medium"><UiLabel>掌握度</UiLabel></span>
            <strong className="text-2xl tabular-nums">{m.avg}%</strong>
            <span className="text-xs text-muted-foreground">{m.level}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full" style={{width:m.avg+'%',background:node.mastery_color??'var(--primary)'}}/>
          </div>
          <dl className="grid grid-cols-3 divide-x pt-2 text-center">
            {[['错题总数',m.total],['已掌握',m.mastered],['待复习',m.pending]].map(([label,value])=>
              <div key={label}><dt className="text-xs text-muted-foreground"><UiLabel>{label}</UiLabel></dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd></div>)}
          </dl>
        </section>
        {node.description && <p className="text-sm leading-6">{guidance[level]}</p>}
      </>}
      <div className="mt-auto grid gap-2">
        {path && node.knowledge_point_id && <Button variant="outline" onClick={path}><Route/><UiLabel>查看学习路径</UiLabel></Button>}
        <Button variant="outline" onClick={()=>{close();focus();}}><LocateFixed/><UiLabel>聚焦该节点</UiLabel></Button>
        {!!m?.total && node.knowledge_point_id && <Button variant="outline" asChild>
          <Link href={`/student/errors?knowledge_point_id=${node.knowledge_point_id}&course_id=${node.course_id}`}>
            <BookOpen/><UiLabel>{m.pending ? `查看相关错题（${m.pending} 题待复习）` : `查看已掌握错题（${m.mastered} 题）`}</UiLabel>
          </Link>
        </Button>}
        {node.knowledge_point_id && <Button asChild>
          <Link href={'/student/assistant?q='+encodeURIComponent(`请结合例子讲解${courseName ? "《"+courseName+"》中的" : ""}「${node.name}」的原理、难点和学习方法`)}>
            <Sparkles/><UiLabel>去 AI 答疑</UiLabel>
          </Link>
        </Button>}
      </div>
    </SheetContent>
  </Sheet>;
}
