'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { Ellipsis, Download, AlertTriangle, ListTree, Sun, Moon, Maximize, Minimize, Network, Orbit, GitFork, Route } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useKnowledgeGraph, type Filter } from '@/features/learning/use-knowledge-graph';
import { LearningPath } from '@/features/learning/learning-path';
import { KnowledgeDetails } from '@/features/learning/knowledge-details';
import { MapControls } from '@/features/learning/map-controls';
import type { GraphData } from '@/lib/knowledge-tree';
import { apiFetch } from '@/lib/api-fetch';
import { ChoiceField, SearchField } from '@/components/ui/workspace';
import { SetActiveNav } from '@/components/app-shell';
import { classifyMastery } from '@/lib/domain';
interface CourseInfo { id: number; name: string; }
const FILTER_META: { key: Filter; label: string; color: string; count: keyof GraphData['masteryStats'] | null }[] = [
  { key: 'all', label: '全部', color: '#64748b', count: null },
  { key:'basic',label:'基本掌握',color:'#d97706',count:'basics' },
  { key: 'weak', label: '薄弱', color: '#ef4444', count: 'weak' },
  { key: 'unlearned', label: '未学', color: '#94a3b8', count: 'unlearned' },
  { key: 'mastered', label: '已掌握', color: '#10b981', count: 'mastered' },
];

export default function KnowledgeGraphPage() {
  const uiText=useUiText();
  const [graphData, setGraphData] = useState<GraphData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [courseId, setCourseId] = useState(0);
  const [fullscreen,setFullscreen]=useState<HTMLElement|null>(null);
  const isFs=!!fullscreen;
  const tools=useRef<HTMLDetailsElement>(null);
  function closeTools() {
    if(!tools.current) return;
    tools.current.open=false;
    tools.current.querySelector('summary')?.focus();
  }
  useEffect(()=>{
    const dismiss=(event:PointerEvent)=>{
      if(tools.current?.open && !tools.current.contains(event.target as Node)) tools.current.open=false;
    };
    document.addEventListener('pointerdown',dismiss);
    return ()=>document.removeEventListener('pointerdown',dismiss);
  },[]);
  const [courses, setCourses] = useState<CourseInfo[]>([]);
  const [leftOpen,setLeftOpen]=useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [dark, setDark] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  const searchParams = useSearchParams();
  const qFocusKp = searchParams.get('focus_kp');
  const qCourse = searchParams.get('course_id');
  const focusKpId = qFocusKp ? Number(qFocusKp) : null;
  const [searchTerm, setSearchTerm] = useState('');

  const pathView = searchParams.get('view')==='path';
  const graph = useKnowledgeGraph(pathView ? null : graphData,filter,dark,setError);
  const {viewMode,setViewMode,maxDepth,setMaxDepth,selectedNode,setSelectedNode,
    svgRef,containerRef,tooltipRef,T,zoomToNode,locateNode,exportSVG,exportPNG}=graph;
  function switchView(mode:typeof viewMode|'path', point?:number|null) {
    setLeftOpen(false);
    setSelectedNode(null);
    setSearchTerm('');
    const url=new URL(window.location.href);
    if(mode==='path') url.searchParams.set('view','path');
    else {
      url.searchParams.delete('view');
      setViewMode(mode);
    }
    if(point) {
      url.searchParams.set('focus_kp',String(point));
      setFilter('all');
      setMaxDepth(3);
    } else url.searchParams.delete('focus_kp');
    window.history.replaceState(null,'',url);
  }

  useEffect(()=>{
    const request = new AbortController();
    apiFetch('/api/student/courses',{signal:request.signal}).then(r=>r.json()).then(d=>{
      if(request.signal.aborted) return;
      if(!d.success) throw new Error();
      const list:CourseInfo[]=d.data;
      setCourses(list);
      if (!list.length || (qCourse && !list.some(c=>c.id===Number(qCourse)))) {
        setCourseId(0);
        setSelectedNode(null);
        setGraphData(null);
        setLoading(false);
        setError(list.length ? '该课程已不可用，请在上方重新选择课程' : '当前暂无可用课程');
        return;
      }
      setCourseId(cur=>list.find(c=>c.id===Number(qCourse))?.id ?? list.find(c=>c.id===cur)?.id ?? list[0].id);
    }).catch(()=>{
      if(!request.signal.aborted){setLoading(false);setError('课程加载失败，请重试');}
    });
    return ()=>request.abort();
  },[qCourse,retryTick,setSelectedNode]);


  useEffect(() => {
    if (!courseId) return;
    const request = new AbortController(); setLoading(true); setError(null); setGraphData(null);
    const p = new URLSearchParams({ course_id: String(courseId), fresh:'1' });
    setLeftOpen(false);
    setFilter('all');
    setSelectedNode(null);
    setSearchTerm('');
    apiFetch(`/api/student/knowledge-graph?${p}`,{signal:request.signal}).then((r) => r.json()).then((d) => {
      if (!request.signal.aborted) {
        if (d.success && d.data?.course?.id === courseId) { setGraphData(d.data); setError(null); }
        else { setError(d.error || '当前课程不可用，请刷新后重试'); setGraphData(null); }
        setLoading(false);
      }
    }).catch((err) => {
      if (!request.signal.aborted) { setError(err.message || '网络错误，请稍后重试'); setLoading(false); }
    });
    return () => request.abort();
  }, [courseId, retryTick, setSelectedNode]);

  useEffect(() => {
    const onFs=()=>setFullscreen(document.fullscreenElement===pageRef.current?pageRef.current:null);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const focused=useRef('');
  // 从错题本跳转：focus_kp 定位到对应知识点（自动切课 + 展开路径 + 缩放 + 打开抽屉）
  useEffect(() => {
    if (pathView || focusKpId==null || !graphData || loading) {focused.current='';return;}
    const key=courseId+'-'+focusKpId;
    if(focused.current===key)return;
    const target = graphData.nodes.find((n) => n.knowledge_point_id === focusKpId);
    if (!target) return;
    if (target.course_id !== courseId) return;
    const t=setTimeout(()=>{focused.current=key;locateNode(target.id);},60);
    return () => clearTimeout(t);
  }, [pathView, focusKpId, graphData, courseId, loading, locateNode]);



  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (pageRef.current?.requestFullscreen) await pageRef.current.requestFullscreen();
      else toast.error(localMessage("当前设备不支持全屏"));
    } catch { toast.error(localMessage('无法切换全屏，请检查浏览器权限')); }
  };

  const allKps = useMemo(() => graphData?.nodes.filter((n) => n.is_leaf) || [], [graphData]);
  const fKps=searchTerm?allKps.filter(k=>k.name.toLowerCase().includes(searchTerm.trim().toLowerCase())
    && (filter==='all'||classifyMastery(k.mastery)===filter)).slice(0,10):[];
  const stat = useMemo(() => {
    if (!graphData) return null;
    const t = { total: allKps.length, mastered: 0, basics: 0, weak: 0, unlearned: 0 };
    for (const n of allKps) {
      const lv = classifyMastery(n.mastery);
      if (lv === 'mastered') t.mastered += 1;
      else if (lv === 'basic') t.basics += 1;
      else if (lv === 'weak') t.weak += 1;
      else t.unlearned += 1;
    }
    return t;
  }, [graphData,allKps]);

  const count=stat?.[filter==='all'?'total':filter==='basic'?'basics':filter] ?? 0;
  return (
    <div ref={pageRef} style={{background:T.panel,color:T.text,borderColor:T.border}}
      className={`flex h-full min-h-[420px] max-md:min-h-[500px] flex-col overflow-hidden rounded-xl border shadow-xs ${dark?'dark':''}`}>
      <SetActiveNav href="/student/knowledge-graph" />

      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] min-[440px]:grid-cols-[minmax(0,1fr)_minmax(9rem,1fr)_auto] items-center gap-1.5 border-b p-2 md:flex md:gap-3 md:px-4 md:py-3 max-md:[&_button]:min-h-11 max-md:[&_input]:h-11">
        <div className="flex min-w-0 items-center gap-2 max-md:w-full">
          <FeatureIcon name="graph" className="hidden size-7 shrink-0 lg:block"/>
          {courses.length===1 && courseId===courses[0].id
          ? <span className="max-w-52 truncate px-1 text-sm font-semibold" title={courses[0].name}>{courses[0].name}</span>
          : <ChoiceField container={fullscreen} label={uiText("图谱课程")} value={courseId?String(courseId):''} className="w-52 min-w-0 max-md:w-full md:max-lg:w-40 [&_[data-slot=select-value]]:block [&_[data-slot=select-value]]:truncate max-md:px-2" disabled={!courses.length}
            options={courses.map(c=>({value:String(c.id),label:c.name}))} onChange={value=>{
              setCourseId(Number(value));
              const url=new URL(window.location.href);
              url.searchParams.set('course_id',value);
              url.searchParams.delete('focus_kp');
              window.history.replaceState(null,'',url);
            }}/>}
        </div>

        <div className="relative min-w-0 flex-1 max-[440px]:col-span-2 max-[440px]:row-start-2">
            <SearchField className="w-full md:max-w-72" placeholder={uiText("搜索知识点")} value={searchTerm} onChange={e=>setSearchTerm(e.target.value)}
              onKeyDown={e=>{
                if(e.key==='Escape') setSearchTerm('');
                if(!pathView && e.key==='Enter' && !e.nativeEvent.isComposing && fKps[0]) {
                  e.preventDefault();
                  locateNode(fKps[0].id);
                  setSearchTerm('');
                }
              }}/>
            {!pathView && searchTerm && !fKps.length && <div role="status" className="absolute top-full z-30 mt-1 w-full rounded-lg border bg-card p-3 text-sm text-muted-foreground"><UiLabel>未找到知识点</UiLabel></div>}
            {!pathView && searchTerm && fKps.length > 0 && (
              <div className="absolute top-full mt-1 w-[min(16rem,66vw)] right-0 md:right-auto md:left-0 md:w-full md:max-w-72 max-h-64 overflow-y-auto rounded-xl shadow-xl border z-30"
                style={{ background: T.panel, borderColor: T.border }}>
                {fKps.map((k) => (
                  <button key={k.id} onClick={() => { setSearchTerm(''); locateNode(k.id); }}
                    className="w-full text-left px-3 py-2 text-sm flex items-center [overflow-wrap:anywhere] gap-2 hover:bg-slate-500/10"
                    style={{ color: T.text }}>
                    <span className="w-2 h-2 rounded-full flex-none" style={{ background: k.mastery_color || '#94a3b8' }} />
                    {k.name}
                    {k.mastery !== null && <span className="ml-auto text-[11px]" style={{ color: T.sub }}>{k.mastery}%</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

        <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5 max-md:col-span-full max-md:grid max-md:grid-cols-4">
          {([['radial','环图',Orbit],['map','脉络',Network],['tree','树图',GitFork],['path','学习路径',Route]] as const).map(([mode,label,Icon])=>
            <button key={mode} aria-pressed={pathView?mode==='path':viewMode===mode} onClick={()=>switchView(mode)}
              className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm font-medium whitespace-nowrap max-md:h-auto max-md:min-w-0 max-md:justify-center max-md:whitespace-normal max-md:break-words max-md:px-1 max-md:text-center max-md:leading-tight text-muted-foreground hover:text-foreground aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-xs lg:px-3">
              <Icon className="hidden size-4 lg:block"/><UiLabel>{label}</UiLabel>
            </button>)}
        </div>
        <details ref={tools} className="relative max-md:col-start-[-2] max-md:row-start-1"
          onKeyDown={e=>{if(e.key==='Escape') closeTools();}}
          onBlur={e=>{if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) e.currentTarget.open=false;}}>
          <summary aria-label={uiText("更多图谱工具")} title={uiText("更多图谱工具")}
            className="flex size-11 cursor-pointer list-none items-center justify-center rounded-lg border hover:bg-muted md:size-9 [&::-webkit-details-marker]:hidden">
            <Ellipsis className="size-5"/>
            {filter!=='all' && <span className="absolute top-1 right-1 size-2 rounded-full bg-primary lg:hidden"/>}
          </summary>
          <div className="absolute right-0 z-40 mt-1 grid max-h-[min(70dvh,26rem)] w-56 gap-1 overflow-y-auto rounded-xl border bg-card p-2 shadow-lg [&_button]:justify-start">
            <div className="mb-1 grid grid-cols-2 gap-1 border-b pb-2 lg:hidden" aria-label={uiText("按掌握度筛选")}>
              {FILTER_META.map(item=><Button key={item.key} variant={filter===item.key?'secondary':'ghost'} size="sm"
                aria-pressed={filter===item.key} onClick={()=>{setFilter(item.key);setLeftOpen(false);closeTools();}}>
                <UiLabel>{item.label}</UiLabel> {stat?.[item.count??'total']??0}
              </Button>)}
            </div>
            {!pathView && <Button variant="ghost" className="lg:hidden" onClick={()=>{setLeftOpen(v=>!v);closeTools();}}>
              <ListTree/><UiLabel>章节导航</UiLabel>
            </Button>}
            <Button variant="ghost" onClick={()=>{closeTools();void toggleFullscreen();}}>
              {isFs?<Minimize/>:<Maximize/>}<UiLabel>{isFs?'退出全屏':'全屏'}</UiLabel>
            </Button>
            <Button variant="ghost" onClick={()=>{closeTools();setDark(v=>!v);}}>
              {dark?<Sun/>:<Moon/>}<UiLabel>{dark?'浅色模式':'深色模式'}</UiLabel>
            </Button>
            {!pathView && <>
              <Button variant="ghost" disabled={!stat} onClick={()=>{closeTools();exportSVG();}} title={uiText("导出SVG")}><Download/><UiLabel>导出 SVG</UiLabel></Button>
              <Button variant="ghost" disabled={!stat} onClick={()=>{closeTools();exportPNG();}} title={uiText("导出PNG")}><Download/><UiLabel>导出 PNG</UiLabel></Button>
            </>}
          </div>
        </details>
      </div>
      <div className="hidden shrink-0 items-center gap-2 overflow-x-auto border-b px-4 py-2 lg:flex" aria-label={uiText("按掌握度筛选")}>
        {!pathView && <button className="mr-1 flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium hover:bg-muted aria-expanded:bg-muted"
          onClick={()=>setLeftOpen(v=>!v)} aria-expanded={leftOpen} aria-label={uiText("章节导航")}>
          <ListTree className="size-4"/><UiLabel>章节</UiLabel>
        </button>}
        {FILTER_META.map(item=><button key={item.key} aria-pressed={filter===item.key} onClick={()=>{setFilter(item.key);setLeftOpen(false);}}
          className="flex h-8 shrink-0 items-center gap-2 rounded-md px-3 text-sm text-muted-foreground hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:font-semibold aria-pressed:text-primary">
          {item.count && <span className="size-2 rounded-full" style={{background:item.color}}/>}
          <UiLabel>{item.label}</UiLabel><span className="tabular-nums">{stat?.[item.count??'total']??0}</span>
        </button>)}
      </div>
      {filter!=='all' && <button onClick={()=>setFilter('all')} className="min-h-11 border-b bg-primary/5 text-sm text-primary lg:hidden">
        {FILTER_META.find(item=>item.key===filter)?.label} · {count} <UiLabel>个　清除筛选</UiLabel>
      </button>}
      <div className="relative flex min-h-0 flex-1">
        {leftOpen && (
          <aside className="absolute inset-y-0 left-0 z-20 w-56 space-y-2 overflow-y-auto border-r bg-card p-3 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold"><FeatureIcon name="book" className="size-6"/><UiLabel>章节导航</UiLabel></h2>
              <Button variant="ghost" size="sm" onClick={()=>setLeftOpen(false)}><UiLabel>收起</UiLabel></Button>
            </div>
            {graph.chapters.map(chapter=><button key={chapter.id}
              className="flex min-h-9 max-md:min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:text-primary"
              onClick={()=>{zoomToNode(chapter.id);setLeftOpen(false);}}>
              <span className="text-xs tabular-nums" style={{color:T.sub}}>{String(chapter.ordinal).padStart(2,'0')}</span>
              {chapter.name.replace(/^第\s*\d+\s*章\s*/,'')}
            </button>)}
          </aside>
        )}
        {/* 画布 */}
        <div className="flex-1 relative" style={{ minWidth: 0 }} ref={containerRef}>
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center z-20" style={{ background: `${T.bg}cc` }}>
              <div className="flex items-center gap-3" style={{ color: T.sub }}>
                <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                <span className="text-sm font-medium"><UiLabel>加载知识图谱...</UiLabel></span>
              </div>
            </div>
          )}
          {!loading && error && (
            <div className="absolute inset-0 flex items-center justify-center z-20" style={{ background: `${T.bg}cc` }}>
              <div className="flex flex-col items-center gap-3 max-w-sm text-center" style={{ color: T.sub }}>
                <AlertTriangle className="w-8 h-8 text-amber-500" />
                <span className="text-sm font-medium"><UiLabel>{error}</UiLabel></span>
                <button onClick={() => { setError(null); setRetryTick((t) => t + 1); }}
                  className="px-4 py-2 text-sm text-primary-foreground rounded-lg bg-primary hover:bg-primary/90 transition-colors">
                  <UiLabel>重试</UiLabel>
                </button>
              </div>
            </div>
          )}
          {pathView && graphData && !error && <LearningPath data={graphData} filter={filter}
            search={searchTerm} focusId={focusKpId} details={setSelectedNode}
            refresh={()=>setRetryTick(n=>n+1)} clear={()=>{setFilter('all');setSearchTerm('');}}/>}
          {!pathView && <svg ref={svgRef} aria-label={uiText("课程知识脉络")} className="h-full w-full" style={{backgroundColor:T.bg,backgroundImage:'radial-gradient('+T.border+' 1px, transparent 1px)',backgroundSize:'22px 22px'}}/>}

          {!pathView && stat && !count && <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-card text-sm">
            <UiLabel>暂无符合条件的知识点</UiLabel>
            {filter!=='all' && <Button variant="outline" onClick={()=>setFilter('all')}><UiLabel>查看全部</UiLabel></Button>}
          </div>}
          <div ref={tooltipRef} className="absolute hidden whitespace-pre-line break-all rounded-xl px-3 py-2 text-sm leading-6 shadow-lg pointer-events-none z-30"
            style={{ maxWidth: 280, background: T.hintBg, border: `1px solid ${T.border}`, backdropFilter: 'blur(6px)' }} />

        </div>
      </div>
      {!pathView && <footer className="flex items-center justify-between gap-2 border-t px-2 py-2 max-md:[&_button]:size-11 max-[380px]:flex-wrap md:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className={viewMode==='map'?'text-xs text-muted-foreground':'hidden text-xs text-muted-foreground md:block'}><UiLabel>{viewMode!=='tree'?count+' 个知识点':(graphData?.totalNodes??0)+' 节点 · '+(graphData?.totalEdges??0)+' 关系'}</UiLabel></span>
          {viewMode==='map'? <span className="hidden truncate text-xs text-muted-foreground md:block"><UiLabel>拖动画布 · 点击章节可折叠</UiLabel></span> :
            <div className="flex rounded-lg border p-0.5">
              {[{ v: 1, l: 'L1' }, { v: 2, l: 'L2' }, { v: 3, l: 'L3' }].map(({ v, l }) => (
                <button key={v} aria-pressed={maxDepth===v} onClick={() => setMaxDepth(v)}
                  className="px-2.5 py-1 text-xs font-medium rounded-md transition-colors" aria-label={uiText('显示层级 L'+v)}
                  style={maxDepth === v ? { color: T.text, background: T.bg } : { color: T.sub }}>
                  {l}
                </button>
              ))}
            </div>
          }
        </div>
        <MapControls {...graph}/>
      </footer>}
      {selectedNode && <KnowledgeDetails node={selectedNode} close={()=>setSelectedNode(null)}
        path={pathView?undefined:()=>switchView('path',selectedNode.knowledge_point_id)}
        courseName={graphData?.course.name}
        focus={()=>pathView?switchView('map',selectedNode.knowledge_point_id):zoomToNode(selectedNode.id)} container={fullscreen} dark={dark}/>}
    </div>
  );
}
