'use client';
import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { taskToolbar } from '@/features/learning/student-task-styles';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { createPortal } from 'react-dom';
import { apiFetch } from '@/lib/api-fetch';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Loader2, Download, X, Eye, RotateCcw } from 'lucide-react';
import { ErrorCard, isDue, type ErrorItem } from '@/features/learning/error-card';
import { usePractice } from '@/features/learning/use-practice';
import { PracticeDialog } from '@/features/learning/practice-dialog';
import { SearchField, ChoiceField, PageFrame, Pager, Toolbar } from '@/components/ui/workspace';
import { exportCsv } from '@/lib/export-utils';

import { ERROR_TYPE_LABELS as errorTypeLabels, QUESTION_TYPE_LABELS as questionTypeLabels } from '@/lib/labels';

const ALL_QUESTION_TYPES = ['single_choice','multiple_choice','fill_blank','judgment','short_answer','code','attachment','essay'];
function canonicalType(type:string) {
  return type==='multi_choice'?'multiple_choice':type==='programming'?'code':type;
}

export default function StudentErrors() {
  const searchParams = useSearchParams();
  const kpIdFromQuery = searchParams.get('knowledge_point_id') || searchParams.get('kp_id');
  const courseIdFromQuery = searchParams.get('course_id');
  return <ErrorWorkspace key={JSON.stringify([kpIdFromQuery,courseIdFromQuery])}
    kpIdFromQuery={kpIdFromQuery} courseIdFromQuery={courseIdFromQuery} />;
}

function ErrorWorkspace({kpIdFromQuery,courseIdFromQuery}:{kpIdFromQuery:string|null;courseIdFromQuery:string|null}) {
  const uiText=useUiText();
  const router = useRouter();
  const [errors, setErrors] = useState<ErrorItem[]>([]);
  const [analyzingId, setAnalyzingId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterCourse, setFilterCourse] = useState('all');
  const [filterType, setFilterType] = useState('all');
  const [filterStatus,setFilterStatus] = useState('pending');
  const [page,setPage] = useState(1);
  const [kpFilterName, setKpFilterName] = useState('');
  const [toast, setToast] = useState<{ message: string; kpName: string } | null>(null);

  const practice=usePractice();
  const [search,setSearch]=useState('');
  const [loadError,setLoadError] = useState(false);
  const [retry,setRetry] = useState(0);
  const [updating,setUpdating] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    setFilterCourse('all');
    setKpFilterName('');
    setPage(1);
    const query = new URLSearchParams();
    if (kpIdFromQuery) query.set('kp_id',kpIdFromQuery);
    if (courseIdFromQuery) query.set('course_id',courseIdFromQuery);
    apiFetch('/api/student/errors?'+query, {signal:controller.signal})
      .then(r=>r.json())
      .then(data=>{
        if (controller.signal.aborted) return;
        if (!data.success) throw new Error();
        const mapped:ErrorItem[]=data.data;
        setErrors(mapped);
        if (kpIdFromQuery && mapped.length) setKpFilterName(mapped[0].knowledge_point_name);
      })
      .catch(()=>{if(!controller.signal.aborted) setLoadError(true);})
      .finally(()=>{if(!controller.signal.aborted) setLoading(false);});
    return ()=>controller.abort();
  }, [kpIdFromQuery,courseIdFromQuery,retry]);

  // 自测模式：默认隐藏答案/解析，点击后再显示，形成「先回忆后核对」的复习体验
  const [practiceMode, setPracticeMode] = useState(false);
  const [revealedId, setRevealedId] = useState<number | null>(null);

  // Toast auto-dismiss — must be before any early return
  useEffect(() => {
    if (toast) { const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); }
  }, [toast]);

  const updateReview = async (errorId:number,status:'reviewing'|'mastered')=>{
    setUpdating(true);
    try {
      const res = await apiFetch('/api/student/errors', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error_id: errorId, review_status: status }),
      });
      const d = await res.json();
      if (res.ok && d.success) {
        if (status==='mastered' || d.data?.status === 'mastered') {
          setErrors(prev => prev.map(e => e.id === errorId ? { ...e, review_status: 'mastered', next_review_at: null } : e));
          const err = errors.find((e) => e.id === errorId);
          if (err) setToast({ message: '已归档到已掌握列表', kpName: err.knowledge_point_name });
        } else {
          // 以下一响应中的服务端排期为准（间隔策略调整时前端自动跟随）
          setErrors(prev => prev.map(e => e.id === errorId ? { ...e, due:false, review_count: (e.review_count || 0) + 1, next_review_at: d.data?.next_review_at ?? e.next_review_at } : e));
          const err = errors.find((e) => e.id === errorId);
          if (err) setToast({ message: '本次复习完成，下次复习已按间隔排期', kpName: err.knowledge_point_name });
        }
      } else {
        setToast({ message: d.error || '操作失败', kpName: '' });
      }
    } catch {
      setToast({ message: '网络错误，请稍后重试', kpName: '' });
    } finally {
      setUpdating(false);
    }
  };

  const handleAIAnalysis = useCallback(async (errorId: number) => {
    setAnalyzingId(errorId);
    setExpandedId(errorId);
    try {
      const err = errors.find((e) => e.id === errorId);
      if (!err) return;
      const res = await apiFetch('/api/ai/analyze-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error_book_id: errorId }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setErrors((prev) =>
            prev.map((e) =>
              e.id === errorId ? { ...e, aiAnalysis: data.data, error_analysis: data.data.error_analysis } : e
            )
          );
          return;
        }
      } else {
        // 503：AI 服务未配置 → 弹窗引导到管理端配置
        const errData = await res.json().catch(() => null);
        if (errData && errData.code === 'AI_NOT_CONFIGURED') {
          setToast({ message: errData.error, kpName: 'AI 服务配置' });
          setAnalyzingId(null);
          return;
        }
      }
      setToast({message:'未能生成解析，请稍后重试',kpName:''});
    } catch {
      setToast({message:'解析请求失败，请检查网络后重试',kpName:''});
    } finally {
      setAnalyzingId(null);
    }
  }, [errors]);

  // 错因分布（用于概览统计卡）——必须在任何 early return 之前声明（hook 顺序稳定性）
  const errorTypeDist = useMemo(() => {
    const m = new Map<string, number>();
    errors.forEach((e) => { const k = errorTypeLabels[e.error_type] || '其他'; m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].map(([name, count]) => ({ name, count, pct: errors.length ? count / errors.length * 100 : 0 })).sort((a, b) => b.count - a.count);
  }, [errors]);

  if (loading) {
    return (
      <div role="status" aria-label={uiText("正在加载错题")} className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (loadError) return <Card className="items-center py-10"><p role="alert"><UiLabel>错题加载失败</UiLabel></p><Button onClick={()=>setRetry(v=>v+1)}><UiLabel>重试</UiLabel></Button></Card>;
  const courses = new Map(errors.map(e=>[String(e.course_id),e.course_name || '未知课程']));
  const term=search.trim().toLowerCase();
  const filtered = errors.filter(e=>(filterCourse==='all'||String(e.course_id)===filterCourse)
    && (!term || [e.knowledge_point_name,e.assignment_title,e.question_content].some(t=>t?.toLowerCase().includes(term)))
    && (filterType==='all'||canonicalType(e.question_type)===filterType));
  const pending = filtered.filter(e=>e.review_status!=='mastered');
  const mastered = filtered.filter(e=>e.review_status==='mastered');
  const due = pending.filter(isDue);
  const results = filterStatus==='due'?due:filterStatus==='pending'?pending:filterStatus==='mastered'?mastered:filtered;
  const scoped = Boolean(kpIdFromQuery || courseIdFromQuery);
  const types = ALL_QUESTION_TYPES.filter(type=>errors.some(e=>canonicalType(e.question_type)===type));
  const field = 'w-full min-w-0 max-md:min-h-11 max-md:px-2 max-[360px]:gap-0.5 max-[360px]:px-1 max-[360px]:text-xs md:w-36 [&_[data-slot=select-value]]:truncate';
  function reset() {
    if (scoped) router.push('/student/errors');
    setFilterCourse('all');
    setFilterType('all');
    setSearch('');
    setPage(1);
    setFilterStatus('pending');
  }
  const size = 5;
  const currentPage = Math.min(page,Math.max(1,Math.ceil(results.length/size)));

  return (
    <PageFrame>
      {/* Toast */}
      {toast && createPortal(
        <div className="fixed top-4 right-4 z-50 max-w-[calc(100vw-2rem)] [overflow-wrap:anywhere]">
          <div role="status" className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-lg">
            <div className="flex-1 min-w-0">
              <p className="text-sm text-foreground font-medium"><UiLabel>{toast.message}</UiLabel></p>
              {toast.kpName && <p className="text-xs text-muted-foreground">{toast.kpName}</p>}
            </div>
            <button aria-label={uiText("关闭提示")} onClick={() => setToast(null)} className="rounded p-2 transition-colors hover:bg-muted">
              <X className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
          </div>
        </div>
      , document.body)
      }
      <Toolbar className={taskToolbar}>
        <div className="flex w-full items-center gap-1 md:contents">
          <SearchField className="w-auto min-w-0 flex-1 max-md:[&_input]:h-11 md:min-w-44 md:max-w-72" value={search}
            placeholder={uiText("搜索题目、知识点或作业")} onChange={e=>{setSearch(e.target.value);setPage(1);}}/>
          <Button aria-label={uiText("重置")} title={uiText("重置")} variant="ghost" size="icon" className="max-md:size-11 md:order-1" onClick={reset}><RotateCcw/></Button>
          <Button variant="ghost" size="icon" aria-label={uiText("导出全部记录")} title={uiText("导出全部记录")} disabled={!errors.length}
            className="max-md:size-11 md:order-3"
            onClick={() => {
              const rows = errors.map(e => ({
                课程: e.course_name || '', 知识点: e.knowledge_point_name || '',
                错因: errorTypeLabels[e.error_type] || '其他错误',
                状态: e.review_status === 'mastered' ? '已掌握' : '待复习',
                记录时间: new Date(e.created_at).toLocaleDateString('zh-CN'),
              }));
              exportCsv('我的错题本', [
                { header: '课程', key: '课程' }, { header: '知识点', key: '知识点' },
                { header: '错因', key: '错因' }, { header: '状态', key: '状态' },
                { header: '记录时间', key: '记录时间' },
              ], rows);
            }}
          ><Download/></Button>
        </div>
        <div className="flex w-full min-w-0 items-center gap-2 md:contents">
          {courses.size>1 && <ChoiceField className={field} label={uiText("课程")} value={filterCourse} onChange={v=>{setFilterCourse(v);setPage(1);}} options={[
            {value:'all',label:'全部课程'},...Array.from(courses,([value,label])=>({value,label}))
          ]}/>}
          {types.length>1 && <ChoiceField className={field} label={uiText("题型")} value={filterType} onChange={v=>{setFilterType(v);setPage(1);}} options={[
            {value:'all',label:'全部题型'},...types.map(value=>({value,label:questionTypeLabels[value]}))
          ]}/>}
          {!!errors.length && <Button variant={practiceMode?'default':'outline'} aria-pressed={practiceMode}
            className="ml-auto rounded-full max-md:h-11 max-md:gap-1 max-md:px-2 md:order-2"
            onClick={()=>{setRevealedId(null);setExpandedId(null);setPracticeMode(!practiceMode);}}>
            <Eye className="max-md:hidden"/><UiLabel>{practiceMode?'退出自测':'自测模式'}</UiLabel>
          </Button>}
        </div>
        {scoped && <Button variant="secondary" aria-label={uiText("清除筛选")} title={uiText("清除筛选")} className="max-w-full max-md:h-11 md:order-4"
          onClick={()=>router.push('/student/errors')}>
          <span className="truncate"><UiLabel>{kpFilterName || [...courses.values()][0] || '已限定复习范围'}</UiLabel></span><X/>
        </Button>}
      </Toolbar>
      {errors.length === 0 ? (
        <Card className="items-center gap-2 px-4 py-10 text-center">
          <FeatureIcon name="errors" className="size-10"/>
          <p className="font-medium"><UiLabel>{scoped?'这个范围内还没有错题':'还没有错题记录'}</UiLabel></p>
          {scoped ? <Button variant="outline" onClick={reset}><UiLabel>查看全部</UiLabel></Button> :
            <Button variant="outline" onClick={()=>router.push('/student/assignments')}><UiLabel>查看作业</UiLabel></Button>}
        </Card>
      ) : (
        <Tabs id="review-list" className="scroll-mt-4" value={filterStatus} onValueChange={v=>{setFilterStatus(v);setPage(1);}}>
          <TabsList className="grid h-12 w-full grid-cols-4 sm:inline-flex sm:h-10 sm:w-auto [&_button]:px-1 [&_button]:text-xs sm:[&_button]:px-3 sm:[&_button]:text-sm">
            <TabsTrigger value="due"><UiLabel>到期</UiLabel> {due.length}</TabsTrigger>
            <TabsTrigger value="pending"><UiLabel>待复习</UiLabel> {pending.length}</TabsTrigger>
            <TabsTrigger value="mastered"><UiLabel>已掌握</UiLabel> {mastered.length}</TabsTrigger>
            <TabsTrigger value="all"><UiLabel>全部</UiLabel> {filtered.length}</TabsTrigger>
          </TabsList>
          <TabsContent value={filterStatus} className="mt-2 min-w-0 space-y-4">
            {results.slice((currentPage-1)*size,currentPage*size).map(err=>
              <ErrorCard key={err.id} cached={practice.cache.has(err.id)} startPractice={practice.startPractice}
                {...{err,practiceMode,updating,analyzingId,expandedId,revealedId,setRevealedId,setExpandedId,handleAIAnalysis,updateReview}}/>)}
            {!results.length && <div className="space-y-3 py-8 text-center text-sm text-muted-foreground">
              <p><UiLabel>{filterStatus==='due'?'暂无到期错题':'当前筛选下没有错题'}</UiLabel></p>
              <Button variant="outline" onClick={()=>{setFilterCourse('all');setFilterType('all');setSearch('');setPage(1);setFilterStatus('all');}}><UiLabel>查看全部</UiLabel></Button>
            </div>}
            <Pager page={currentPage} total={results.length} size={size} onChange={v=>{
              setPage(v);
              document.getElementById('review-list')?.scrollIntoView({block:'start'});
            }}/>
          </TabsContent>
        </Tabs>
      )}

      {errorTypeDist.length>0 && <details className="rounded-xl border bg-card px-4 py-3">
        <summary className="cursor-pointer text-sm font-medium"><FeatureIcon name="chart" className="mx-2 inline-block size-6 align-middle"/><UiLabel>错因分布 ·</UiLabel> {errorTypeDist[0].name}<UiLabel>最多，共</UiLabel> {errorTypeDist[0].count} <UiLabel>题</UiLabel></summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {errorTypeDist.slice(0, 8).map((t) => (
              <div key={t.name} className="rounded-xl bg-muted/60 p-3">
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <span className="text-foreground font-medium"><UiLabel>{t.name}</UiLabel></span>
                  <span className="text-muted-foreground text-xs">{t.count} <UiLabel>道 ·</UiLabel> {Math.round(t.pct)}%</span>
                </div>
                <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${t.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
      </details>}

      <PracticeDialog {...practice}/>
    </PageFrame>
  );
}
