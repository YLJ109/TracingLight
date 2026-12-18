import * as d3 from 'd3';
import type { Branch } from '@/lib/knowledge-tree';
import { classifyMastery } from '@/lib/domain';

import { connector, mapLayout, type MapItem } from './map-layout';
export type { MapItem } from './map-layout';

export function chapterMap(root:Branch,filter:string,depth:number,collapsed:Set<string>):MapItem {
  const chapters:MapItem[]=[];
  for (const [index,chapter] of (root.children??root.hidden??[]).entries()) {
    const leaves:MapItem[]=[];
    function visit(node:Branch) {
      if (node.is_leaf && (filter==='all'||classifyMastery(node.mastery)===filter)) {
        leaves.push({id:node.id,name:node.name,mastery:node.mastery,detail:node.mastery===null?'未学':node.mastery+'%',tone:node.mastery_color??undefined});
      }
      for (const child of node.children??node.hidden??[]) visit(child);
    }
    visit(chapter);
    if (filter!=='all' && !leaves.length) continue;
    const hidden=collapsed.has(chapter.id)||depth===1;
    chapters.push({id:chapter.id,ordinal:index+1,name:chapter.name.replace(/^第\s*\d+\s*章\s*/,''),detail:String(leaves.length),
      hidden,children:hidden?[]:leaves});
  }
  return {id:root.id,name:root.name,children:chapters};
}

type Theme = {text:string;sub:string;panel:string;border:string;bg:string};
const palette = ['#087f78','#476bd6','#8056c4','#1879ab','#bd671b','#ae5288'];

export function drawMap(svg: SVGSVGElement, root: MapItem, theme: Theme, select: (id:string)=>void,
  relations = false, onZoom?: (percent:number)=>void, uiText:(text:string)=>string=text=>text) {
  const fontFamily = getComputedStyle(svg).fontFamily;
  const canvas = d3.select(svg).interrupt();
  canvas.selectAll('*').remove();
  const { nodes, stacked, scale, dx, dy } = mapLayout(root, svg.clientWidth, svg.clientHeight, relations);
  const layer = canvas.append('g');
  const points = new Map<string,[number,number]>();
  const dark = theme.panel !== '#ffffff';
  const ink = (branch:number) => {
    const base = palette[branch % palette.length];
    return dark ? d3.interpolateRgb(base,'#fff')(0.43) : base;
  };
  const zoom = d3.zoom<SVGSVGElement,unknown>().scaleExtent([0.15,4]).on('zoom',e=>{
    layer.attr('transform',e.transform);
    onZoom?.(Math.round(e.transform.k * 100));
  });
  canvas.call(zoom).on('dblclick.zoom',null);
  const lines = layer.selectAll('path').data(nodes.filter(n=>n.parent)).join('path')
    .attr('d',n=>connector(n,stacked)).attr('stroke',n=>ink(n.branch))
    .attr('stroke-opacity',n=>n.level===1?0.62:0.43)
    .attr('stroke-width',n=>n.level===1?2.6:1.8).attr('fill','none');
  const groups = layer.selectAll('g').data(nodes).join('g')
    .attr('transform',n=>`translate(${n.x},${n.y})`).attr('data-node',n=>n.item.id);

  groups.each(function(node) {
    const {item, x, y, w, h, level, branch} = node;
    points.set(item.id,[x,y]);
    const g = d3.select(this);
    const color = level ? ink(branch) : '#075f5c';
    const mix = (ratio:number) => d3.interpolateRgb(theme.panel,color)(ratio);
    const border = !level ? color : level===1 ? mix(0.44) : theme.border;
    const interactive = level>0 && (relations || level===2 || Number(item.detail)>0);
    const box = g.append('rect').attr('x',-w/2).attr('y',-h/2).attr('width',w).attr('height',h)
      .attr('rx',level===2?10:14).attr('fill',!level?color:level===1&&!relations?mix(dark?0.12:0.065):theme.panel)
      .attr('stroke',border).attr('stroke-width',1.2);
    if (interactive) {
      const activate = () => select(item.id);
      const highlight = (active:boolean) => {
        box.attr('stroke',active?color:border).attr('stroke-width',active?2:1.2);
        groups.classed('kg-dim-hover',n=>active && !!n.level && n.branch!==branch);
        lines.classed('kg-dim-hover',n=>active && n.branch!==branch);
      };
      g.attr('role','button').attr('tabindex',0).attr('aria-label',item.name+' '+(item.detail??''))
        .style('cursor','pointer').on('click',activate).on('keydown',(event:KeyboardEvent)=>{
          if (event.key==='Enter'||event.key===' ') {event.preventDefault();activate();}
        }).on('mouseenter focus',()=>highlight(true)).on('mouseleave blur',()=>highlight(false));
      if (!relations && level===1) g.attr('aria-expanded',!item.hidden);
    }
    g.append('title').text([item.name,item.detail].join(' '));
    function label(text:string, x:number, y:number, size:number, fill:string, maxWidth:number, anchor='start', weight=500) {
      const element=g.append('text').attr('x',x).attr('y',y).attr('dominant-baseline','central').attr('text-anchor',anchor)
        .attr('font-family',fontFamily).attr('font-size',size).attr('font-weight',weight).attr('fill',fill).text(text);
      if (element.node()!.getComputedTextLength()<=maxWidth) return;
      const chars=Array.from(text);
      let lo=0, hi=chars.length;
      while (hi-lo>1) {
        const mid=(hi+lo)>>1;
        element.text(chars.slice(0,mid).join('')+'…');
        if (element.node()!.getComputedTextLength()>maxWidth) hi=mid;
        else lo=mid;
      }
      element.text(chars.slice(0,lo).join('')+'…');
    }
    if (!level) {
      label(item.name,0,-11,17,'#fff',w-18,'middle',700);
      label(uiText(item.detail??((root.children?.length??0)+' 个章节')),0,15,13,'#b9f3e9',w-16,'middle');
    } else if (relations) {
      g.append('circle').attr('cx',20-w/2).attr('cy',-16).attr('r',5).attr('fill',color);
      label(item.name,34-w/2,-16,15,theme.text,w-46,'start',650);
      const tags = item.relations ?? [];
      tags.slice(0,3).forEach((value,i)=>{
        const x=14-w/2+i*69;
        const text=i===2 && tags.length>3 ? '+'+(tags.length-2) : value;
        g.append('path').attr('d',`M${x+6},4h50q6,0 6,6v12q0,6 -6,6h-50q-6,0 -6,-6v-12q0,-6 6,-6`).attr('fill',mix(0.09));
        label(uiText(text),x+31,16,12,color,58,'middle',600);
      });
    } else if (level===1) {
      const cx=26-w/2;
      g.append('circle').attr('cx',cx).attr('r',15).attr('fill',mix(0.14));
      label(String(branch+1).padStart(2,'0'),cx,0,12,color,27,'middle',700);
      label(item.name,50-w/2,stacked?0:-10,14,theme.text,w-76,'start',650);
      if (!stacked) label(uiText(item.detail+' 个知识点'),50-w/2,12,12,color,w-78);
      if (interactive) label(item.hidden?'+':'−',w/2-16,0,18,color,18,'middle');
    } else {
      const cx=21-w/2, r=8;
      const circle=()=>g.append('circle').attr('cx',cx).attr('r',r).attr('fill','none').attr('stroke-width',3);
      circle().attr('stroke',theme.border);
      if (item.mastery!=null) circle().attr('stroke',item.tone??color).attr('stroke-linecap','round')
        .attr('transform',`rotate(-90 ${cx} 0)`).attr('stroke-dasharray',`${2*Math.PI*r*item.mastery/100} 60`);
      label(item.name,39-w/2,0,14,theme.text,w-98);
      label(item.detail??'',w/2-12,0,13,theme.sub,48,'end',600);
    }
  });
  const initial=d3.zoomIdentity.translate(dx,dy).scale(scale);
  canvas.call(zoom.transform,initial);
  return {zoom,points,initial};
}
