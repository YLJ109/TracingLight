import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useEffect, useRef, useMemo, useState } from 'react';
import * as d3 from 'd3';
import { MapControls } from './map-controls';
import { drawMap, type MapItem } from './knowledge-map';

interface Point {id:number;name:string;description:string|null}
interface Relation {from:number;to:number;kind:string}
const labels:Record<string,string>={belong_to:'隶属',parent:'包含',prerequisite:'先修',related:'关联',expands:'扩展'};

export function RelationshipMap({points,relations,current,choose}:{
  points:Point[];relations:Relation[];current:Point;choose:(id:number)=>void;
}) {
  const uiText=useUiText();
  const ref=useRef<SVGSVGElement>(null);
  const layout=useRef<ReturnType<typeof drawMap> | null>(null);
  const [zoomPercent,setZoomPercent]=useState(100);
  const children=useMemo(()=>{
    const links=new Map<number,Set<string>>();
    for(const edge of relations) {
      if (edge.from!==current.id && edge.to!==current.id) continue;
      const outgoing=edge.from===current.id;
      const other=outgoing?edge.to:edge.from;
      const group=links.get(other)??new Set<string>();
      group.add((outgoing?'→ ':'← ')+(labels[edge.kind]??'关联'));
      links.set(other,group);
    }
    return points.filter(p=>links.has(p.id)).map(p=>({
      id:String(p.id),name:p.name,relations:[...links.get(p.id)!],detail:[...links.get(p.id)!].join('  '),
    } satisfies MapItem));
  },[points,relations,current]);
  useEffect(()=>{
    const svg=ref.current!;
    const observer=new ResizeObserver(()=>{
      if (!svg.clientWidth) return;
      layout.current=drawMap(svg,{id:String(current.id),name:current.name,detail:children.length+' 个关联知识点',children},
        {panel:'#ffffff',text:'#172c3b',sub:'#51667b',bg:'#f8fafc',border:'#dce5ed'},id=>choose(Number(id)),true,setZoomPercent,uiText);
    });
    observer.observe(svg);
    return ()=>{observer.disconnect();layout.current=null;};

  },[children,current,choose,uiText]);
  function scale(factor:number) {
    const map=layout.current;
    if (!map || !ref.current) return;
    const canvas=d3.select(ref.current);
    if (factor) map.zoom.scaleBy(canvas,factor);
    else canvas.call(map.zoom.transform,map.initial);
  }
  return <section className="flex min-w-0 flex-col overflow-hidden bg-card">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <h2 className="break-words font-semibold">{current.name}</h2>
      <span className="text-xs text-muted-foreground"><UiLabel>→ 出向关系　← 入向关系</UiLabel></span>
      {current.description && <p className="w-full break-all text-sm text-muted-foreground">{current.description}</p>}
    </header>
    <svg ref={ref} aria-label={uiText("知识点关系图")} className="hidden h-[52vh] min-h-80 w-full grow bg-slate-50 md:block"
      style={{backgroundImage:'radial-gradient(#dae3eb 1px,transparent 1px)',backgroundSize:'20px 20px'}}/>
    <div className="divide-y md:hidden">
      {children.map(item=><button key={item.id} onClick={()=>choose(Number(item.id))} className="flex w-full flex-wrap justify-between gap-2 p-4 text-sm">
        <span className="break-all">{item.name}</span>
        <span className="flex flex-wrap gap-1">{item.relations.map(label=>
          <span key={label} className="rounded bg-primary/10 px-2 py-1 text-xs text-primary"><UiLabel>{label}</UiLabel></span>)}</span>
      </button>)}
    </div>
    <footer className="flex items-center justify-between gap-3 border-t px-4 py-2">
      <span className="text-xs text-muted-foreground"><UiLabel>{children.length ? children.length+' 个关联知识点' : '该知识点暂无关联'}</UiLabel></span>
      <div className="hidden md:block"><MapControls zoomPercent={zoomPercent} zoomIn={()=>scale(1.25)}
        zoomOut={()=>scale(0.8)} reset={()=>scale(0)}/></div>
    </footer>
  </section>;
}
