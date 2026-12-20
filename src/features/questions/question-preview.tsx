import RichContent from '@/components/rich-content';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight,BookOpen,CheckCircle2,ChevronRight,Copy,FileCheck2,Loader2,Save,Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/workspace';
import { DIFFICULTY_LABELS, QUESTION_TYPE_LABELS } from '@/lib/labels';
import { questionOptions } from '@/features/assignments/question-options';
import { Solution } from './solution';
import type { Generation } from './use-generation';
import type { Candidate,Catalog } from './questions';

function checkQuestion(q:Candidate){
  if(!q.answer?.trim())return '缺少参考答案';
  if(q.question_type.includes('choice')){
    const keys=questionOptions(q.options).map(o=>o.key);
    if(keys.length<3)return '选项少于 3 个';
    if([...q.answer].some(k=>!keys.includes(k)))return '答案与选项不符';
  }
  return q.content.trim().length<8?'题干过短':'';
}

async function copy(q:Candidate){
  const lines=questionOptions(q.options).map(o=>o.key+'. '+o.text);
  try {
    await navigator.clipboard.writeText([
      QUESTION_TYPE_LABELS[q.question_type]+' · '+DIFFICULTY_LABELS[q.difficulty],
      q.content,...lines,'答案　'+q.answer,q.analysis?'解析　'+q.analysis:'',
    ].filter(Boolean).join('\n'));
    toast.success(localMessage('题目已复制'));
  }catch{toast.error(localMessage('复制失败，请检查剪贴板权限'));}
}

function ScopePicker({courses,knowledgePoints,generation}:Catalog&{generation:Generation}){
  const uiText=useUiText();
  const [search,setSearch]=useState('');
  const {config,changeScope}=generation;
  const isTopic=!!config.course;
  const options=isTopic?knowledgePoints:courses;
  const matches=options.filter(o=>o.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="p-4 sm:p-5">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-sm font-medium"><UiLabel>{isTopic?'选择出题知识点':'选择出题课程'}</UiLabel>
        <span className="ml-2 text-xs text-muted-foreground">{options.length} <UiLabel>个</UiLabel></span>
      </h3>
      {options.length>6&&<SearchField className="w-full sm:w-48" placeholder={uiText("快速查找")} value={search} onChange={e=>setSearch(e.target.value)}/>}
    </div>
    <ul className="grid max-h-[25rem] gap-x-4 overflow-auto sm:grid-cols-2">
      {matches.map((row,i)=><li key={row.id} className="min-w-0 border-b">
        <button onClick={()=>isTopic?changeScope(config.course,String(row.id)):changeScope(String(row.id),'')}
          className="group flex w-full items-center gap-3 rounded-md px-2 py-3 text-left text-sm hover:bg-muted/70 hover:text-primary">
          <span className="text-xs tabular-nums text-muted-foreground">{String(i+1).padStart(2,'0')}</span>
          <span className="min-w-0 flex-1 truncate" title={row.name}>{row.name}</span>
          <ChevronRight className="size-4 text-muted-foreground group-hover:text-primary"/>
        </button>
      </li>)}
    </ul>
    {!matches.length&&<p className="py-10 text-center text-sm text-muted-foreground"><UiLabel>{search?'没有匹配的结果':'这门课程还没有知识点，请先新建知识点。'}</UiLabel></p>}
  </div>;
}

export function QuestionPreview({generation,courses,knowledgePoints,creating}:Catalog&{generation:Generation;creating:boolean}) {
  const uiText=useUiText();
  const {config,items,issue,saved,selected,generating,saving,toggle,remove,save}=generation;
  const busy=generating||saving;
  const topic=knowledgePoints.find(o=>String(o.id)===config.topic);
  const checks=items.map(checkQuestion);
  return <section className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs">
    <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
      <h2 className="flex min-w-0 items-center gap-2 font-semibold"><FileCheck2 className="size-4 shrink-0 text-primary"/><UiLabel>候选题预览</UiLabel></h2>
      <Button asChild size="sm" variant="ghost"><Link href={'/teacher/questions/bank'+(config.course?'?course_id='+config.course:'')}><UiLabel>查看题库</UiLabel><ArrowRight/></Link></Button>
    </header>
    {generating&&<div role="status" className="flex items-center gap-2 bg-muted/50 px-4 py-3 text-sm">
      <Loader2 className="size-4 animate-spin text-primary"/><UiLabel>正在生成</UiLabel> {config.count} <UiLabel>道</UiLabel><UiLabel>{QUESTION_TYPE_LABELS[config.type]}</UiLabel>…
    </div>}
    {issue&&<div role="alert" className="m-4 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive [overflow-wrap:anywhere]">{issue}</div>}
    {saved>0&&<p role="status" className="flex items-center gap-2 px-4 py-3 text-sm text-primary"><CheckCircle2 className="size-4"/><UiLabel>已入库</UiLabel> {saved} <UiLabel>题</UiLabel></p>}
    {!topic?<fieldset disabled={creating}><ScopePicker key={config.course} {...{courses,knowledgePoints,generation}}/></fieldset>:
      !items.length?<div className="grid justify-items-center gap-3 px-4 py-16 text-center">
        <div className="grid size-12 place-items-center rounded-xl bg-primary/10 text-primary"><BookOpen/></div>
        <h3 className="max-w-full break-words font-semibold">{topic.name}</h3>
        <p className="text-sm text-muted-foreground"><UiLabel>{QUESTION_TYPE_LABELS[config.type]}</UiLabel> · <UiLabel>{DIFFICULTY_LABELS[config.difficulty]}</UiLabel> · {config.count||'—'} <UiLabel>题</UiLabel></p>
        <p className="text-sm text-muted-foreground"><UiLabel>{saved?'已保存全部选中的题目，可在题库中编辑。':'生成后可核对选项、答案和解析，再勾选入库。'}</UiLabel></p>
      </div>:<>
        <div className="flex flex-wrap items-center gap-3 border-b bg-muted/40 px-4 py-3 text-sm">
          <div className="mr-auto min-w-0">
            <p className="truncate font-medium">{topic.name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground"><UiLabel>已选</UiLabel> {selected.size} / {items.length} <UiLabel>题 · 自检通过</UiLabel> {checks.filter(s=>!s).length} <UiLabel>题</UiLabel></p>
          </div>
          <Button onClick={save} disabled={busy||!selected.size}><Save/><UiLabel>{saving?'入库中…':'确认入库'}</UiLabel></Button>
        </div>
        <ol className="divide-y">
          {items.map((q,i)=><li key={i} className="space-y-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" className="size-4 accent-primary" title={uiText("勾选后才会入库")} checked={selected.has(i)} disabled={busy} onChange={()=>toggle(i)}/>
                <UiLabel>第</UiLabel> {i+1} <UiLabel>题</UiLabel>
              </label>
              <span className="text-xs text-muted-foreground"><UiLabel>{QUESTION_TYPE_LABELS[q.question_type]}</UiLabel> · <UiLabel>{DIFFICULTY_LABELS[q.difficulty]}</UiLabel> · {q.default_score} <UiLabel>分</UiLabel></span>
              <Button className="ml-auto size-8" variant="ghost" size="icon" aria-label={uiText("复制题目")} title={uiText("复制题目")} onClick={()=>copy(q)}><Copy/></Button>
              <Button className="size-8 hover:text-destructive" variant="ghost" size="icon" aria-label={uiText("移除候选题")} title={uiText("移除候选题")} disabled={busy} onClick={()=>remove(i)}><Trash2/></Button>
            </div>
            <RichContent content={q.content} className="text-sm font-medium leading-6" />
            {checks[i]&&<p className="text-sm text-amber-800">{checks[i]}<UiLabel>，请核对后入库</UiLabel></p>}
            <Solution question={q}/>
          </li>)}
        </ol>
      </>}
  </section>;
}
