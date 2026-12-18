import { Label as UiLabel } from '@/i18n/locale';
import { taskAction, taskCount, taskSurface } from '@/features/learning/student-task-styles';
import { cn } from '@/lib/utils';
import { FeatureIcon } from '@/components/ui/feature-icon';
import Link from 'next/link';
import { BookOpen, Route, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePractice } from '@/features/learning/use-practice';
import { PracticeDialog } from '@/features/learning/practice-dialog';

const errorTypeLabels: Record<string, string> = {
  concept_confusion: "概念混淆", calculation_error: "计算错误", calculation: "计算错误",
  logic_error: "逻辑错误", logic: "逻辑错误", knowledge_missing: "知识缺失", knowledge: "知识缺失",
  careless: "粗心大意", empty: "未作答", incomplete: "未答完整", wrong: "答案错误",
  method_error: "方法错误", expression: "表达问题", step_missing: "步骤缺失", other: "其他",
};
const materialTypeLabels: Record<string, string> = {
  video: "视频", document: "文档", slide: "课件",
};

// ===== 类型定义 =====
interface KnowledgeMastery {
  id: number; name: string; mastery: number; errorCount: number;
  level: "strong" | "medium" | "weak"; courseId: number; courseName: string;
}
interface WeakPoint {
  knowledgePointId: number; name: string; masteryRate: number; errorCount: number; courseId: number;
  recentErrors: Array<{ id: number; content: string; difficulty: string; errorType: string }>;
  prerequisites: Array<{ nodeName: string; mastery: number }>;
  relatedKnowledge: Array<{ nodeName: string; mastery: number }>;
  aiSuggestion: string; priority: "P0" | "P1" | "P2";
  materialCount: number;
  materials: Array<{ id: number; title: string; type: string; duration: number; url: string; courseId: number; progress: number }>;
}
interface UpcomingExam { id: number; title: string; examDate: string; location: string; daysUntil: number; }
interface AiInsight { type: "warning" | "success" | "info"; icon: string; title: string; detail: string; }

export interface RecommendData {
  knowledgeMastery: KnowledgeMastery[];
  masteryByCourse: Record<number, KnowledgeMastery[]>;
  weakPoints: WeakPoint[];
  totalErrors: number;
  overallMastery: number;
  strongCount: number;
  mediumCount: number;
  weakCount: number;
  radarData: Array<{ dimension: string; label: string; score: number }>;
  trendData: Array<{ date: string; mastery: number }>;
  courseComparison: Array<{ courseId: number; name: string; shortName: string; avgMastery: number; kpCount: number; errorCount: number }>;
  upcomingExams: UpcomingExam[]; aiInsights: AiInsight[]; courses: Array<{ id: number; name: string; short_name: string }>;
}

export function Topics({data,details,refresh,showTab,courseId}:{
  data:RecommendData; details:boolean; refresh:()=>void; showTab:(tab:string)=>void; courseId?:number;
}) {
  const practice=usePractice(refresh);
  const mastery=data.knowledgeMastery.filter(k=>!courseId || k.courseId===courseId);
  // 详细分析只返回全局前八项。按课查看时仍能根据该课的掌握记录开始练习。
  const targets=mastery.filter(k=>k.level==='weak').sort((a,b)=>a.mastery-b.mastery);
  const points=targets.slice(0,details?8:3);
  const courseName=data.courses.find(c=>c.id===courseId)?.name;
  const path='/student/knowledge-graph?view=path'+(courseId?'&course_id='+courseId:'');
  if(!points.length) return <section className={cn(taskSurface,"space-y-3 p-5")}>
    <h2 className="flex items-center gap-2 font-semibold"><FeatureIcon name="compass" className="size-6 shrink-0"/><UiLabel>{mastery.length?'已测知识点中暂无薄弱项':'还没有知识点掌握记录'}</UiLabel></h2>
    <p className="text-sm text-muted-foreground"><UiLabel>{mastery.length?'可以沿学习路径复习已学内容。':'先从课程材料或知识点练习开始。'}</UiLabel></p>
    <Button asChild className={taskAction}><Link href={path}><Route/><UiLabel>学习路径</UiLabel></Link></Button>
    <PracticeDialog {...practice}/>
  </section>;
  return <section className="space-y-3 [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
      <h2 className="flex min-w-0 items-center gap-2 text-lg font-semibold sm:text-xl">
        <span><UiLabel>{details?'优先复习的知识点':'建议先学'}</UiLabel>{courseName && ' · '+courseName}</span>
        <span className={taskCount}>{points.length}</span>
      </h2>
      <Button size="sm" variant="link" className="px-0 max-md:min-h-11" onClick={()=>showTab(details?'plan':'weak')}>
        <UiLabel>{details?'查看学习规划':'薄弱分析'}</UiLabel>
      </Button>
    </header>
    <div className="grid gap-3">
      {points.map(point=>{
        const wp=data.weakPoints.find(item=>item.knowledgePointId===point.id);
        const params='course_id='+point.courseId+'&knowledge_point_id='+point.id;
        return <article key={point.id} className={cn(taskSurface,'min-w-0 space-y-2 px-3 py-3 sm:px-5 sm:py-4')}>
          <div className="flex items-center gap-2 sm:gap-3">
            <FeatureIcon name={point.errorCount>0?'errors':'practice'} className="size-10 sm:size-11"/>
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="text-[15px] font-semibold sm:text-base">{point.name}</h3>
              <p className="text-xs leading-5 text-muted-foreground sm:text-sm">
                {!courseName && <span className="max-sm:block">{point.courseName}<span className="max-sm:hidden"> · </span></span>}
                <UiLabel>掌握度</UiLabel> <span className="font-medium tabular-nums text-amber-700">{point.mastery}%</span>
                {point.errorCount>0?<span className="inline-block"> <UiLabel>· 错题</UiLabel> {point.errorCount} <UiLabel>道</UiLabel></span>:' · 建议先巩固基础概念'}</p>
            </div>
            <Button variant="secondary" className={cn(taskAction,'w-20 px-2 sm:w-24')} onClick={()=>practice.startPractice({
              id:point.id,knowledge_point_id:point.id,knowledge_point_name:point.name,
            })}><UiLabel>{practice.cache.has(point.id)?'继续练习':'开始练习'}</UiLabel></Button>
          </div>
          {details && wp && <div className="space-y-3 rounded-lg bg-muted/50 p-3 text-sm">
            <p><strong className="mr-2 font-medium"><UiLabel>复习建议</UiLabel></strong>{wp.aiSuggestion}</p>
            {wp.prerequisites.length>0 && <p className="text-muted-foreground"><UiLabel>同课已掌握知识 ·</UiLabel> {wp.prerequisites.map(k=>k.nodeName+' '+k.mastery+'%').join('、')}</p>}
            {wp.recentErrors.length>0 && <div><h4 className="font-medium"><UiLabel>典型错题</UiLabel></h4>
              {wp.recentErrors.map(e=><p key={e.id} className="mt-1 text-muted-foreground">
                <UiLabel>{errorTypeLabels[e.errorType]||'其他错误'}</UiLabel> · {e.content?.slice(0,60)}{e.content?.length>60?'…':''}</p>)}
            </div>}
            {wp.materials.length>0 && <div>
              <Link href={'/student/learn?'+params} className="inline-flex min-h-9 items-center gap-1 font-medium text-primary">
                <BookOpen className="size-4"/><UiLabel>查看全部材料（</UiLabel>{wp.materialCount}）</Link>
              {wp.materials.slice(0,3).map(m=><Link key={m.id} href={'/student/learn?'+params+'&material_id='+m.id}
                className="flex min-h-11 items-center gap-3 border-t py-1 hover:text-primary">
                <span className="text-xs text-muted-foreground"><UiLabel>{materialTypeLabels[m.type]||'文档'}</UiLabel></span>
                <span className="flex-1">{m.title}</span><span className="text-xs"><UiLabel>{m.duration?m.duration+' 分钟 · ':''}</UiLabel>{m.progress}%</span>
              </Link>)}
            </div>}
          </div>}
          <div className="flex flex-wrap items-center gap-x-4 text-sm font-medium text-primary sm:pl-14 [&_a]:inline-flex [&_a]:min-h-8 [&_a]:items-center [&_a]:gap-1 max-md:[&_a]:min-h-11">
            <Link href={'/student/knowledge-graph?view=path&course_id='+point.courseId+'&focus_kp='+point.id}>
              <Route className="size-4"/><UiLabel>学习路径</UiLabel>
            </Link>
            {point.errorCount>0 && <Link href={'/student/errors?'+params}><UiLabel>专项错题</UiLabel></Link>}
            <Link prefetch={false} href={'/student/assistant?q='+encodeURIComponent('请讲解《'+point.courseName+'》中的「'+point.name+'」，给出学习方法和例题。')}>
              <Sparkles className="size-4"/><UiLabel>问 AI</UiLabel></Link>
            {details && <Link href="/student/learn"><UiLabel>今日学习</UiLabel></Link>}
          </div>
        </article>;
      })}
    </div>
    <PracticeDialog {...practice}/>
  </section>;
}
