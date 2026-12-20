import { useUiText } from '@/i18n/locale';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chapterMap, drawMap } from '@/features/learning/knowledge-map';
import { badgeRadius, overviewDepth, radialGraph, radialLayout } from './radial-layout';
import * as d3 from 'd3';
import { buildTree, toggleBranch, revealNode, type Branch, type GraphData, type APINode } from '@/lib/knowledge-tree';
import { classifyMastery } from '@/lib/domain';


type TreeNode = d3.HierarchyPointNode<Branch>;
type TreeLink = d3.HierarchyPointLink<Branch>;
export type Filter = 'basic' | 'all' | 'weak' | 'unlearned' | 'mastered';

export const THEMES = {
  light: {
    bg: '#fafbfc', panel: '#ffffff', border: '#e2e8f0', text: '#1e293b', sub: '#64748b',
    ring: '#e2e8f0', ringStrong: '#cbd5e1', hintBg: 'rgba(255,255,255,.92)',
  },
  dark: {
    bg: '#0d1420', panel: '#141c2b', border: '#263043', text: '#e2e8f0', sub: '#94a3b8',
    ring: '#233650', ringStrong: '#3b4a63', hintBg: 'rgba(16,24,39,.88)',
  },
};

export function useKnowledgeGraph(graphData: GraphData | null, filter: Filter, dark: boolean,
  setError: (message:string)=>void) {
  const uiText=useUiText();
  const [zoomPercent,setZoomPercent] = useState(100);
  const [viewMode, setViewMode] = useState<'map' | 'radial' | 'tree'>('radial');
  const collapsed=useRef(new Set<string>());
  const fitted=useRef(d3.zoomIdentity);
  const [compact, setCompact] = useState(false);
  const [depth, setDepth] = useState<{graph: GraphData | null; mode: typeof viewMode; value: number}>();
  const visibleGraph = useMemo(() => graphData && viewMode === 'radial'
    ? radialGraph(graphData, filter) : graphData, [graphData, viewMode, filter]);
  const chapters = useMemo(() => {
    if (!visibleGraph) return [];
    const ids = new Set(visibleGraph.nodes.map(node => node.id));
    return visibleGraph.chapters.map((chapter, i) => ({ ...chapter, ordinal: i + 1 }))
      .filter(chapter => ids.has(chapter.id));
  }, [visibleGraph]);
  const maxDepth = depth && depth.graph === visibleGraph && depth.mode === viewMode ? depth.value
    : visibleGraph && viewMode === 'radial' ? overviewDepth(visibleGraph, compact) : 3;
  const setMaxDepth = (value: number) => setDepth({ graph: visibleGraph, mode: viewMode, value });

  const [selectedNode, setSelectedNode] = useState<APINode | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<Branch | null>(null);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const posRef = useRef<Map<string, [number, number]>>(new Map());
  const T = (dark ? THEMES.dark : THEMES.light);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const renderGraph = useCallback(function draw() {
    if (!svgRef.current || !rootRef.current || !graphData || !containerRef.current) return;
    try {
      if (tooltipRef.current) tooltipRef.current.style.display='none';
      if (viewMode==='map') {
        const root=chapterMap(rootRef.current,filter,3,collapsed.current);
        const layout=drawMap(svgRef.current,root,T,id=>{
          const node=graphData.nodes.find(n=>n.id===id);
          if (node?.is_leaf) {setSelectedNode(node);return;}
          if (collapsed.current.has(id)) collapsed.current.delete(id);
          else collapsed.current.add(id);
          draw();
          const target = Array.from(svgRef.current?.querySelectorAll<SVGGElement>('[data-node]') ?? [])
            .find(element => element.dataset.node===id);
          target?.focus({preventScroll:true});
        },false,setZoomPercent,uiText);
        zoomRef.current=layout.zoom;
        posRef.current=layout.points;
        fitted.current=layout.initial;
        return;
      }
      const svg = d3.select(svgRef.current).interrupt();
      const W = containerRef.current.clientWidth;
      const H = containerRef.current.clientHeight;
      if (W === 0 || H === 0) return;
      svg.selectAll('*').remove();

      const g = svg.append('g').attr('class', 'main-g');

      const hRoot = d3.hierarchy(rootRef.current) as TreeNode;
      const maxD = (d3.max(hRoot.descendants(), (d) => d.depth) || 2) + 1;

      const radial = viewMode==='radial';
      const ring = radial ? radialLayout(hRoot, W, H) : null;
      const leafCount=hRoot.leaves().length;
      const treeHeight=Math.max(H-66,leafCount*22);
      const treeWidth=Math.max(W-224,(maxD-1)*184);
      for (const radius of ring?.rings ?? []) {
        g.append('circle').attr('r', radius).attr('fill', 'none').attr('stroke', T.ringStrong)
          .attr('stroke-dasharray', '3 5');
      }
      const zoom = d3.zoom<SVGSVGElement,unknown>().scaleExtent([Math.min(0.15, ring?.fit ?? 1),4]).on('zoom',ev=>{
        g.attr('transform',ev.transform);
        setZoomPercent(Math.round(ev.transform.k*100));
      });
      svg.call(zoom).on('dblclick.zoom',null);
      zoomRef.current=zoom;
      const fit=ring?.fit ?? Math.min(1,(H-32)/treeHeight,(W-32)/(treeWidth+174));
      fitted.current=radial ? d3.zoomIdentity.translate(W/2,H/2).scale(fit)
        : d3.zoomIdentity.translate((W-(treeWidth+118)*fit)/2,(H-treeHeight*fit)/2).scale(fit);
      svg.call(zoom.transform,fitted.current);
      posRef.current = ring?.points ?? new Map();
      if (ring) {
        const linkGen = d3.linkRadial<TreeLink, TreeNode>().angle((d) => d.x).radius((d) => d.y);
        g.append('g').selectAll('path').data(hRoot.links()).join('path')
          .attr('d', edge => edge.source.depth ? linkGen(edge) : 'M0,0L'+ring.points.get(edge.target.data.id)!.join(','))
          .attr('fill', 'none')
          .attr('stroke', (d) => d.target.data.group_color || '#cbd5e1')
          .attr('stroke-width', (d) => d.target.depth <= 2 ? 1.6 : 1.25)
          .attr('stroke-opacity', 0.5);
      } else {
        d3.cluster<Branch>().size([treeHeight,treeWidth]).separation((a,b)=>a.parent===b.parent?1:1.14)(hRoot);
        hRoot.descendants().forEach((d) => { const t = d.x; d.x = d.y; d.y = t; posRef.current.set(d.data.id, [d.x, d.y]); });
        g.append('g').selectAll('path').data(hRoot.links()).join('path')
          .attr('d', d3.linkHorizontal<TreeLink, TreeNode>().x((d) => d.x).y((d) => d.y)).attr('fill', 'none')
          .attr('stroke', (d) => d.target.data.group_color || '#cbd5e1')
          .attr('stroke-width', (d) => d.target.depth <= 2 ? 1.6 : 0.8)
          .attr('stroke-opacity', (d) => d.target.depth <= 2 ? 0.45 : 0.25);
      }

      // P3 掌握度筛选：计算需要保留的节点(命中叶子 + 其全部祖先)
      const keep = new Set<string>();
      if (!radial && filter !== 'all') {
        hRoot.descendants().forEach((d) => { if (d.data.is_leaf && classifyMastery(d.data.mastery) === filter) keep.add(d.data.id); });
        let changed = true;
        while (changed) {
          changed = false;
          hRoot.descendants().forEach((d) => {
            if (keep.has(d.data.id) && d.parent && !keep.has(d.parent.data.id)) { keep.add(d.parent.data.id); changed = true; }
          });
        }
      }

      // Nodes
      const ng = g.append('g').attr('class', 'nodes')
        .selectAll('g').data(hRoot.descendants()).join('g')
        .attr('transform',d=>'translate('+posRef.current.get(d.data.id)!.join(',')+')')
        .attr('role','button').attr('data-node',d=>d.data.id).attr('aria-label',d=>d.data.name)
        .attr('tabindex',0).attr('cursor','pointer');

      // P3 掌握度筛选：非命中分支整体降暗
      if (!radial && filter !== 'all') ng.filter((d) => !keep.has(d.data.id)).classed('kg-dim', true);


      const chapterNumbers = new Map(chapters.map(chapter => [chapter.id, chapter.ordinal]));
      ng.each(function(d) {
        const el=d3.select(this);
        const [x,y]=posRef.current.get(d.data.id)!;
        const side=x<0?-1:1;
        const color=d.depth ? d.data.group_color || '#087c72' : '#086e65';
        const size=ring ? badgeRadius(d) : d.depth<=1 ? 10 : d.children || d.data.hidden ? 7 : 5;
        if (ring) {
          el.append('circle').attr('class', 'halo').attr('r', size + (d.depth ? 4 : 7))
            .attr('fill', d.data.mastery_color || color).attr('fill-opacity', 0.13);
        }
        el.append('circle').attr('class','badge').attr('r',size).attr('fill',d.data.is_leaf?T.panel:color)
          .attr('stroke',d.data.mastery_color || color).attr('stroke-width',d.data.is_leaf?3:1);
        const hub = radial && !d.depth;
        if (d.children || d.data.hidden) el.attr('aria-expanded', !!d.children);
        if (hub) {
          el.append('path').attr('d','M0 -10 Q-5 -14 -12 -13 V-29 Q-5 -30 0 -27 Q5 -30 12 -29 V-13 Q5 -14 0 -10 V-27')
            .attr('fill','none').attr('stroke','white').attr('stroke-width',1.8).attr('stroke-linejoin','round');
        }
        if (ring && d.data.is_leaf) {
          el.append('circle').attr('r',4.5).attr('fill',d.data.mastery_color || color);
        } else if (d.children || d.data.hidden) {
          const ordinal = d.depth === 1 && ring && chapterNumbers.get(d.data.id);
          el.append('text').attr('text-anchor','middle').attr('y',hub?26:0)
            .attr('dominant-baseline','central').attr('fill','white').attr('font-weight',600)
            .attr('font-size',ordinal ? 13 : ring ? 17 : 12)
            .text(ordinal ? String(ordinal).padStart(2,'0') : d.children?'−':'+');
          if (ordinal && d.data.hidden) {
            el.append('circle').attr('cx',12).attr('cy',-12).attr('r',6.5).attr('fill',T.panel).attr('stroke',color);
            el.append('path').attr('d','M9,-12h6M12,-15v6').attr('stroke',color).attr('stroke-width',1.6);
          }
        }
        if (ring && d.depth && d.children) return;
        const anchor = ring?.labels.get(d.data.id);
        const tx = hub ? 0 : anchor ? anchor[0] - x : size + 9;
        const ty = hub ? 7 : anchor ? anchor[1] - y : 0;
        if (anchor) {
          el.insert('path',':first-child').attr('fill','none').attr('stroke',color).attr('stroke-opacity',0.6)
            .attr('d',`M0,0 L${tx-side*4},${ty}`);
        }
        const label=el.append('text').attr('x',tx).attr('y',ty).attr('dominant-baseline','central')
          .attr('text-anchor',hub?'middle':radial&&side<0?'end':'start').attr('font-size',hub ? 13 : ring ? 12 : d.depth<=1?14:13)
          .attr('font-weight',d.depth<=1?650:500).attr('fill',hub?'white':T.text)
          .attr('paint-order','stroke').attr('stroke',hub?color:T.bg).attr('stroke-width',4);
        const available = hub ? 89 : ring && anchor
          ? Math.min(216, W / (2 * fit) - Math.abs(anchor[0]) - 9) : 136;
        const title = ring && d.depth === 1
          ? d.data.name.replace(/^第\s*\d+\s*章\s*/, '').replace(/^项目[一二三四五六七八九十\d]+\s+/, '')
          : d.data.name;
        const name=Array.from(title || d.data.name).slice(0,32);
        label.text(name.join(''));
        while (name.length>1 && label.node()!.getComputedTextLength()>available) {
          name.pop();
          label.text(name.join('')+'…');
        }
      });
      // —— 事件：单击详情 / 展开收起，悬停高亮邻居（P0 去冲突、P0 hover 高亮）——
      ng.on('click', function (ev: MouseEvent, d: TreeNode) {
        ev.stopPropagation();
        const nd = d.data as APINode;
        if (!nd.is_leaf) {
          toggleBranch(d.data);
          draw();
          if (!ev.detail) {
            const target = Array.from(svgRef.current?.querySelectorAll<SVGGElement>('[data-node]') ?? [])
              .find(element => element.dataset.node === nd.id);
            target?.focus({ preventScroll: true });
          }
          return;
        }
        setSelectedNode(nd); // 单选叶子 = 只在右侧抽屉开详情，不再与缩放冲突
      })
      .on('keydown',function(ev:KeyboardEvent){
        if(ev.key==='Enter' || ev.key===' '){
          ev.preventDefault();
          ev.currentTarget?.dispatchEvent(new MouseEvent('click',{bubbles:true}));
        }
      })
        .on('mouseenter', function (ev: MouseEvent, d: TreeNode) {
          const s = new Set<string>([d.data.id]);
          if (d.parent) s.add(d.parent.data.id);
          (d.children || []).forEach((c) => s.add(c.data.id));
          (d.data.hidden || []).forEach((c) => s.add(c.id));
          (d.parent?.children || []).forEach((c) => s.add(c.data.id));
          ng.filter((x) => !s.has(x.data.id)).classed('kg-dim-hover', true);
          d3.select(this).select('circle.badge').attr('stroke-width',4);
        })
        .on('mouseleave', function (_event,d) {
          if (tooltipRef.current) tooltipRef.current.style.display='none';
          ng.classed('kg-dim-hover', false);
          d3.select(this).select('circle.badge').attr('stroke-width',d.data.is_leaf?3:1);
        });

      // Tooltip 跟随鼠标（P0）
      const moveTT = function (ev: MouseEvent, d: TreeNode) {
        const tt = tooltipRef.current; if (!tt) return;
        const nd = d.data as APINode;
        const lvls = ['课程', '章节', '小节', '知识点'];
        const m = nd.mastery_detail;
        const lines=[(lvls[nd.node_level]??'')+' · '+nd.name];
        if(nd.description)lines.push(nd.description);
        if(nd.is_leaf && m) {
          lines.push(m.level+' · '+m.avg+'%', '错题 '+m.total+' 题 · 已掌握 '+m.mastered+' 题 · 待复习 '+m.pending+' 题');
        } else if(d.children||d.data.hidden) lines.push(d.children?'点击收起子节点':'点击展开子节点');
        tt.textContent=lines.join('\n');
        tt.style.display='block';
        // 跟随光标，靠近右/下边界自动翻转
        const rect = containerRef.current!.getBoundingClientRect();
        const mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
        const tw = tt.offsetWidth, th = tt.offsetHeight;
        const px = mx + 14 + tw > rect.width ? mx - tw - 10 : mx + 14;
        const py = my + 12 + th > rect.height ? my - th - 8 : my + 12;
        tt.style.left = `${Math.max(0, px)}px`; tt.style.top = `${Math.max(0, py)}px`; tt.style.right = 'auto'; tt.style.bottom = 'auto';
      };
      ng.on('mousemove', moveTT);
    } catch (err) {
      console.error('Knowledge graph render error:', err);
      setError('图谱渲染失败，请刷新页面重试');
    }
  }, [graphData, viewMode, filter, T, setError, uiText, chapters]);

  useEffect(() => {
    collapsed.current.clear();
    if (!graphData && svgRef.current) d3.select(svgRef.current).interrupt().selectAll('*').remove();
    rootRef.current = visibleGraph ? buildTree(visibleGraph, maxDepth) : null;
  }, [visibleGraph, maxDepth, viewMode]);

  useEffect(() => {
    if (rootRef.current) renderGraph();
  }, [renderGraph, maxDepth]);

  useEffect(()=>{
    const container=containerRef.current;
    if(!container) return;
    let frame=0;
    const observer=new ResizeObserver(()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{setCompact(container.clientWidth < 680);renderGraph();});
    });
    observer.observe(container);
    return ()=>{cancelAnimationFrame(frame);observer.disconnect();};
  },[renderGraph]);
  // Export the whole expanded graph, including branches outside the current viewport.
  function snapshot() {
    const svg=svgRef.current;
    const layer=svg?.querySelector('g');
    if (!svg || !layer) return;
    const box=layer.getBBox();
    const width=Math.ceil(box.width+48);
    const height=Math.ceil(box.height+48);
    const c=svg.cloneNode(true) as SVGSVGElement;
    c.querySelector('g')?.removeAttribute('transform');
    c.querySelectorAll('.kg-dim-hover').forEach(node=>node.classList.remove('kg-dim-hover'));
    c.querySelectorAll('.kg-dim').forEach(node=>node.setAttribute('opacity','0.16'));
    c.setAttribute('width', String(width));
    c.setAttribute('height',String(height));
    c.setAttribute('viewBox',`${box.x-24} ${box.y-24} ${width} ${height}`);
    return c;
  }

  const exportSVG = () => {
    const c=snapshot();
    if (!c) return;
    const b = new Blob([new XMLSerializer().serializeToString(c)], { type: 'image/svg+xml' });
    const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u;
    a.download = `知识图谱_${graphData?.course?.short_name || 'export'}.svg`; a.click(); URL.revokeObjectURL(u);
  };

  const exportPNG = () => {
    const c=snapshot();
    if (!c) return;
    const box=c.viewBox.baseVal;
    const factor=Math.min(2,4096/Math.max(box.width,box.height));
    const width=Math.ceil(box.width*factor), height=Math.ceil(box.height*factor);
    c.setAttribute('width',String(width));
    c.setAttribute('height',String(height));
    const bg=document.createElementNS('http://www.w3.org/2000/svg','rect');
    bg.setAttribute('x',String(box.x)); bg.setAttribute('y',String(box.y));
    bg.setAttribute('width',String(box.width)); bg.setAttribute('height',String(box.height));
    bg.setAttribute('fill', T.bg); c.insertBefore(bg, c.firstChild);
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas'); cv.width=width; cv.height=height;
      cv.getContext('2d')!.drawImage(img, 0, 0);
      cv.toBlob((b) => {
        if (!b) return; const u = URL.createObjectURL(b);
        const a = document.createElement('a'); a.href = u;
        a.download = `知识图谱_${graphData?.course?.short_name || 'export'}.png`; a.click(); URL.revokeObjectURL(u);
      }, 'image/png');
    };
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(c))));
  };

  const zi = () => { if (zoomRef.current && svgRef.current) zoomRef.current.scaleBy(d3.select(svgRef.current), 1.35); };
  const zo = () => { if (zoomRef.current && svgRef.current) zoomRef.current.scaleBy(d3.select(svgRef.current), 0.7); };
  const zr = () => {
    if (zoomRef.current && svgRef.current) {
      d3.select(svgRef.current).interrupt().call(zoomRef.current.transform, fitted.current);
    }
  };

  const zoomToNode = useCallback((nid: string) => {
    if (!rootRef.current || !containerRef.current) return;
    if (!svgRef.current || !revealNode(rootRef.current,nid)) return;
    if(viewMode==='map') collapsed.current.clear();
    renderGraph();
    const pos = posRef.current.get(nid);
    if (!pos || !zoomRef.current) return;
    const w = containerRef.current.clientWidth, h = containerRef.current.clientHeight;
    const element=Array.from(svgRef.current.querySelectorAll<SVGGElement>('g[data-node]'))
      .find(group=>group.dataset.node===nid);
    const nodeWidth=element?.getBBox().width || 0;
    const scale=nodeWidth ? Math.min(1.4,(w-32)/nodeWidth) : 1.4;
    const tr = d3.zoomIdentity.translate(w / 2, h / 2).scale(scale).translate(-pos[0], -pos[1]);
    d3.select(svgRef.current).transition().duration(500).call(zoomRef.current.transform, tr);
  }, [renderGraph,viewMode]);

  const locateNode = useCallback((nid: string) => {
    setSelectedNode(graphData?.nodes.find((n) => n.id === nid) || null);
    zoomToNode(nid);
  }, [graphData, zoomToNode]);

  return {
    viewMode,setViewMode,maxDepth,setMaxDepth,selectedNode,setSelectedNode,chapters,
    svgRef,containerRef,tooltipRef,zoomPercent,T,zoomToNode,locateNode,
    zoomIn:zi,zoomOut:zo,reset:zr,exportPNG,exportSVG,
  };
}
