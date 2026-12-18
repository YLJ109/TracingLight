'use client';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { PageFrame } from '@/components/ui/workspace';
import { MaterialLibrary, materialIcon, TYPE_LABEL, type MaterialReadable } from '@/features/learning/material-library';
import { reviewQueue } from '@/lib/study-queue';
import { useState,useEffect,useMemo,useCallback,useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { StudyStart } from '@/features/learning/study-start';
import { RecentMaterials, type StudyMaterial } from '@/features/learning/recent-materials';
import { Button } from '@/components/ui/button';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { DailyPractice,type WeakPoint } from '@/features/learning/daily-practice';
import { DailyReview,type Review } from '@/features/learning/daily-review';
import { MaterialReader } from '@/features/learning/material-reader';
import { Upcoming } from '@/features/learning/upcoming';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { SetActiveNav } from '@/components/app-shell';
function materialKpIds(m: MaterialReadable): number[] {
  const raw = m.knowledge_point_ids;
  let arr: number[] = Array.isArray(raw) ? (raw as number[]) : [];
  if (!Array.isArray(raw) && typeof raw === 'string') {
    try { const p = JSON.parse(raw); arr = Array.isArray(p) ? p : []; } catch { arr = []; }
  }
  return arr;
}

interface TodayData {
  date?: string;
  totals?: { todo?: number; reviews?: number; practice?: number };
  reading?: { minutesTotal?: number; score?: number; todayMinutes?: number };
  dueReviews?:Review[];
  weakPractice?:WeakPoint[];
  sessions?: Array<{ id: number; knowledgePointName: string; sessionType: string; isCompleted?: boolean }>;
}
type MaterialItem = StudyMaterial;

function cameFromCourse(id:number) {
  // 浏览器未暴露前一条同源历史时，退回固定课程路由。
  const history = (window as Window & {navigation?:{
    currentEntry?:{index:number}; entries:()=>Array<{url?:string|null}>;
  }}).navigation;
  const index = history?.currentEntry?.index ?? -1;
  if (!history || index<1) return false;
  const previous = history.entries()[index-1]?.url;
  if (!previous) return false;
  const url = new URL(previous);
  return url.origin===location.origin && url.pathname==='/student/courses' &&
    url.searchParams.get('course_id')===String(id);
}

export default function StudentLearnPage() {
  const uiText=useUiText();
  const router=useRouter();
  const daily = useWorkspaceData<{data:TodayData}>('/api/student/today');
  const library = useWorkspaceData<{data:MaterialItem[]}>('/api/student/materials');
  const today = daily.data?.data ?? {};
  const materials = useMemo(()=>library.data?.data ?? [],[library.data]);
  const loading = !library.data || !!library.error;
  const refreshToday = daily.refresh;
  const fetchMaterials = library.refresh;

  const [reviewOutcomes, setReviewOutcomes] = useState<Record<number, string>>({});
  const [practicedKps, setPracticedKps] = useState<Set<number>>(new Set());
  const searchParams = useSearchParams();
  const [reading, setReading] = useState<MaterialItem | null>(null);
  const openMaterial=useCallback((m:MaterialItem)=>setReading(m),[]);
  const materialId = searchParams.get('material_id');
  const kpIdFromQuery = searchParams.get('knowledge_point_id');
  const selectedCourse = searchParams.get('course_id');
  const fromCourse = searchParams.get('from')==='courses' && !!selectedCourse && !!materialId;
  const openedTarget = useRef('');
  useEffect(() => {
    const key = materialId ? 'material:' + materialId : kpIdFromQuery ? 'kp:' + kpIdFromQuery : '';
    if (!key) { openedTarget.current = ''; return; }
    if (reading || loading || openedTarget.current === key) return;
    const matches = materials.filter(m => (!fromCourse || String(m.course_id)===selectedCourse) &&
      (materialId ? m.id === Number(materialId) : materialKpIds(m).includes(Number(kpIdFromQuery))));
    const target = matches.find(m => !m.behavior?.is_completed) ?? matches[0];
    openedTarget.current = key;
    if (target) openMaterial(target);
    else if (materialId) toast.error(localMessage('该资料已移除或当前课程不可用'));
  }, [materialId, fromCourse, selectedCourse, kpIdFromQuery, materials, reading, loading, openMaterial]);

  // 薄弱知识点 id 集合（用于材料推荐）
  const weakKpIds = useMemo(() => new Set((today.weakPractice || []).map((w) => w.knowledgePointId)), [today.weakPractice]);

  const materialsRecommended = useMemo(() => {
    if (!weakKpIds.size) return [];
    return materials.filter(m => materialKpIds(m).some(id => weakKpIds.has(id))).slice(0, 6);
  }, [materials, weakKpIds]);


  const dueReviews = today.dueReviews || [];
  const weakList = today.weakPractice || [];
  const { remaining: pendingReviews, done: reviewsDone, total: reviewsTotal } = reviewQueue(dueReviews, reviewOutcomes);
  const scoped = selectedCourse ? materials.filter(m=>String(m.course_id)===selectedCourse) : materials;
  const curReview = pendingReviews[0];
  const unpracticed=weakList.filter(k=>!practicedKps.has(k.knowledgePointId));
  return (
    <PageFrame className="mx-auto max-w-[74rem] space-y-5 sm:space-y-6">
      <SetActiveNav href="/student/learn" />
      <Upcoming
        banner={<StudyStart materials={scoped} scoped={!!selectedCourse} openMaterial={openMaterial}
          error={uiText(library.error)} retry={fetchMaterials} loading={loading}/>}
        recent={!loading && <RecentMaterials materials={scoped} openMaterial={openMaterial}/>}
        review={!daily.error && curReview ? {title:curReview.knowledgePointName,count:pendingReviews.length}:undefined}
        practice={!daily.error && unpracticed.length ? {title:unpracticed[0].knowledgePointName,count:unpracticed.length}:undefined}
      />
      {daily.error ? <div role="alert" className="flex items-center justify-between rounded-xl border bg-card p-4">
        <UiLabel>复习任务加载失败</UiLabel><Button variant="outline" onClick={refreshToday}><UiLabel>重试</UiLabel></Button>
      </div> : !daily.data ? <p role="status"><UiLabel>正在加载复习任务…</UiLabel></p> : <>
      {reviewsTotal>0 && <DailyReview key={curReview?.id} {...{curReview,reviewsTotal,reviewsDone}} onDone={(id,outcome)=>{
        setReviewOutcomes(prev=>({...prev,[id]:outcome}));refreshToday();
      }}/> }
      {weakList.length>0 && <DailyPractice topics={weakList} completed={practicedKps} onDone={id=>{
        setPracticedKps(prev=>new Set(prev).add(id));refreshToday();
      }}/> }
      </>}
      {!loading && <section className="space-y-3">
        <header id="materials" tabIndex={-1} className="flex scroll-mt-24 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="flex items-center gap-2 font-semibold"><FeatureIcon name="folder" className="size-6"/><UiLabel>学习材料</UiLabel></h2>
          {!daily.error && today.reading && <span className="text-xs tabular-nums text-muted-foreground">
            <UiLabel>累计阅读</UiLabel> {today.reading.minutesTotal??0} <UiLabel>分钟 · 阅读投入</UiLabel> {today.reading.score??0} <UiLabel>/ 25 分</UiLabel>
          </span>}
        </header>
        <MaterialLibrary key={selectedCourse || 'all'} initialCourse={selectedCourse || 'all'}
          materials={materials} openMaterial={openMaterial}/>
        {!!materialsRecommended.length && !daily.error &&
          <details className="rounded-xl border bg-card px-4 text-sm">
            <summary className="cursor-pointer py-3 font-medium"><UiLabel>薄弱知识点相关材料 ·</UiLabel> {materialsRecommended.length}</summary>
            <div className="grid gap-2 pb-3 sm:grid-cols-2">
              {materialsRecommended.map(m=>
                <button type="button" key={m.id} onClick={()=>openMaterial(m)}
                  className="flex min-w-0 items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-muted">
                  <FeatureIcon name={materialIcon(m.type)} className="size-6 shrink-0"/>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{m.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{m.course_name} · <UiLabel>{TYPE_LABEL[m.type] || '材料'}</UiLabel></span>
                  </span>
                </button>)}
            </div>
          </details>}
      </section>}

      {reading&&<MaterialReader reading={reading} minutes={today.reading?.minutesTotal??0}
        onClose={navigating=>{
          setReading(null);
          if (navigating) return;
          if (fromCourse && String(reading.id)===materialId && String(reading.course_id)===selectedCourse) {
            if (cameFromCourse(reading.course_id)) router.back();
            else router.replace('/student/courses?course_id='+reading.course_id);
            return;
          }
          refreshToday();
          fetchMaterials();
        }}/>}
    </PageFrame>
  );
}