import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import Link from 'next/link';
import { useMemo, useRef } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { classifyMastery, MASTERY_LABEL } from '@/lib/domain';
import { buildLearningPath } from '@/lib/learning-path';
import type { APINode, GraphData } from '@/lib/knowledge-tree';
import { usePractice } from './use-practice';
import { PracticeDialog } from './practice-dialog';
import type { Filter } from './use-knowledge-graph';

export function LearningPath({data,filter,search,focusId,details,refresh,clear}:{
  data:GraphData; filter:Filter; search:string; focusId:number|null; details:(point:APINode)=>void;
  refresh:()=>void; clear:()=>void;
}) {
  const uiText=useUiText();
  const focus = focusId ? 'kp_'+focusId : undefined;
  const steps = useMemo(()=>buildLearningPath(data.nodes,data.edges,data.course.id,focus),[data,focus]);
  const prerequisitesByTarget = useMemo(()=>{
    const nodes = new Map(steps.map(step=>[step.node.id,step.node]));
    const result = new Map<string,Set<APINode>>();
    for (const edge of data.edges) {
      const base = nodes.get(edge.source);
      if (!base || edge.type!=='prerequisite' || edge.source===edge.target) continue;
      const group = result.get(edge.target) ?? new Set<APINode>();
      group.add(base);
      result.set(edge.target,group);
    }
    return result;
  },[data.edges,steps]);
  const completed = useRef(false);
  const actions = usePractice(()=>{ completed.current = true; });
  const query = search.trim().toLowerCase();
  const visible = steps.filter(({node})=>(filter==='all'||classifyMastery(node.mastery)===filter)
    && node.name.toLowerCase().includes(query));
  const current = visible.find(item=>!item.finished || item.node.id===focus);
  const target = steps.find(s=>s.node.id===focus);
  const done = steps.filter(s=>s.finished).length;
  const pending = steps.reduce((n,s)=>n+(s.node.pending??0),0);
  return <section aria-label={uiText("学习路径")} className="absolute inset-0 overflow-y-auto bg-card text-foreground">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b bg-primary/5 px-4 py-3 text-sm">
      <h2 className="flex items-center gap-2 font-semibold"><FeatureIcon name="compass" className="size-6"/><UiLabel>学习诊断</UiLabel></h2>
      <span><UiLabel>已巩固</UiLabel> {done} / {steps.length}</span>
      <span className="text-muted-foreground">{pending} <UiLabel>道错题待复习</UiLabel></span>
      {focus && <span className="w-full [overflow-wrap:anywhere] text-primary"><UiLabel>{target?'学习目标 · '+target.node.name:'当前课程找不到目标知识点'}</UiLabel></span>}
    </div>
    {!visible.length && <div className="grid justify-items-center gap-3 py-12 text-sm">
      <UiLabel>{steps.length?'没有匹配的知识点':'本课程暂无知识点'}</UiLabel>
      {!!steps.length && <Button variant="outline" onClick={clear}><UiLabel>清除筛选</UiLabel></Button>}
    </div>}
    <ol className="divide-y">
      {visible.map((step,index)=>{
        const {node,preparesFor,prerequisites,finished} = step;
        const id = node.knowledge_point_id!;
        const active = current===step;
        const level=classifyMastery(node.mastery);
        const params='course_id='+node.course_id+'&knowledge_point_id='+id;
        const reason=preparesFor?'先修 · 为「'+preparesFor+'」打基础'
          : node.pending ? node.pending+' 道错题待复习'
          : node.mastery===null ? '暂无掌握度记录，建议先学基础概念'
          : finished ? '已掌握，可定期回顾' : level==='basic'?'建议专项练习巩固':'建议回看材料，再做练习';
        return <li key={node.id} aria-current={active?'step':undefined}
          className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-3 py-3 aria-[current=step]:bg-primary/5 md:px-5 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
          <span className={'grid size-7 place-items-center self-start rounded-full text-xs font-semibold tabular-nums '+(active?'bg-primary text-primary-foreground':'bg-muted text-muted-foreground')}>
            {finished?<Check className="size-4"/>:index+1}
          </span>
          <div className="space-y-1 text-sm [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center gap-x-2">
              {active && <span className="text-xs font-medium text-primary"><UiLabel>先学</UiLabel></span>}
              <button className="inline-flex min-h-7 items-center gap-1 text-left font-semibold hover:text-primary max-md:min-h-11" onClick={()=>details(node)}>
                {node.name}<ArrowRight className="size-3.5 shrink-0 text-muted-foreground"/>
              </button>
              {node.id===focus && <span className="text-xs text-primary"><UiLabel>目标</UiLabel></span>}
              <span className="text-xs tabular-nums text-muted-foreground"><UiLabel>{node.mastery===null?'未测':node.mastery+'% · '+(level==='unlearned'?'待加强':MASTERY_LABEL[level])}</UiLabel></span>
            </div>
            <p className="text-muted-foreground"><UiLabel>{reason}</UiLabel></p>
            {prerequisites.length>0 && <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <UiLabel>前置知识</UiLabel>
              {Array.from(prerequisitesByTarget.get(node.id)??[]).filter(base=>prerequisites.includes(base.name)).map(base=>
                <button key={base.id} aria-label={uiText('查看前置知识 '+base.name)}
                  className="min-h-8 max-w-full text-left font-medium text-primary hover:underline max-md:min-h-11"
                  onClick={()=>details(base)}>{base.name}</button>)}
            </div>}
          </div>
          <div className="col-span-2 flex flex-wrap items-center justify-end gap-2 max-md:[&_a]:min-h-11 max-md:[&_button]:min-h-11 lg:col-span-1">
            {node.material_id && <Button variant="ghost" asChild size="sm">
              <Link href={'/student/learn?'+params+'&material_id='+node.material_id}><UiLabel>看材料</UiLabel></Link>
            </Button>}
            {!!node.pending && <Button variant="outline" size="sm" asChild>
              <Link href={'/student/errors?'+params}><UiLabel>错题</UiLabel> {node.pending}</Link>
            </Button>}
            <Button variant={active?'default':'secondary'} size="sm" disabled={!!actions.practice} onClick={async()=>{
              if(document.fullscreenElement) await document.exitFullscreen();
              void actions.startPractice({id,knowledge_point_id:id,knowledge_point_name:node.name});
            }}><UiLabel>{actions.cache.has(id)?'继续练习':'开始练习'}</UiLabel></Button>
          </div>
        </li>;
      })}
    </ol>
    <PracticeDialog {...actions} close={()=>{
      actions.close();
      if(completed.current) {
        completed.current = false;
        refresh();
      }
    }}/>
  </section>;
}
