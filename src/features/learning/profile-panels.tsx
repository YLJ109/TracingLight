import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useProfileCharts,type Archive } from './use-profile-charts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import Link from 'next/link';
import { StatRow,Empty } from './profile-metrics';
import { AlertCircle, BookOpen, CheckCircle2, ChevronRight, Clock, Target, TrendingUp } from 'lucide-react';
export function ProfilePanels({profile,tab}:{profile:Archive;tab:string}){
  const uiText=useUiText();
  const {indicators}=profile;
  const {radarRef,trendRef,compareRef,pieRef,behaviorRef} = useProfileCharts(profile,tab);
  const tierMeta = [
    { key: 'mastered', label: '精通', color: 'text-primary', bar: 'bg-teal-500', ring: 'bg-teal-50 border-teal-200' },
    { key: 'good', label: '良好', color: 'text-blue-600', bar: 'bg-blue-500', ring: 'bg-blue-50 border-blue-200' },
    { key: 'weak', label: '薄弱', color: 'text-amber-600', bar: 'bg-amber-500', ring: 'bg-amber-50 border-amber-200' },
    { key: 'none', label: '未学', color: 'text-red-500', bar: 'bg-red-400', ring: 'bg-red-50 border-red-200' },
  ] as const;
  const mt = profile.masteryTiers;
  return <>
      {/* —— 作业表现 —— */}
      {tab === 'homework' && (
        <div className="space-y-4">
          <div className="grid gap-4 grid-cols-1 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base font-semibold flex items-center gap-2"><FeatureIcon name="trends" className="size-6 shrink-0"/><UiLabel>成绩趋势</UiLabel></CardTitle></CardHeader>
              <CardContent className="pt-0">{profile.trendData.length ? <div ref={trendRef} className="w-full h-64" /> : <Empty text={uiText("暂无已完成作业的成绩记录")} />}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base font-semibold flex items-center gap-2"><FeatureIcon name="chart" className="size-6 shrink-0"/><UiLabel>错因分布</UiLabel></CardTitle></CardHeader>
              <CardContent className="pt-0">{profile.errorData.totalErrors ? <div ref={pieRef} className="w-full h-64" /> : <Empty text={uiText("暂无错题数据")} />}</CardContent>
            </Card>
          </div>
          <div className="grid gap-4 grid-cols-1 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base font-semibold flex items-center gap-2"><FeatureIcon name="work" className="size-6 shrink-0"/><UiLabel>作业指标</UiLabel></CardTitle></CardHeader>
              <CardContent className="grid grid-cols-2 gap-3">
                {indicators.slice(0, 6).map((ind, i) => {
                  const Icon = INDICATOR_ICON_MAP[ind.icon || 'Target'] || Target;
                  const col = INDICATOR_COLOR_MAP[ind.icon || ''] || 'slate';
                  return (
                    <div key={i} className="rounded-lg bg-muted/50 p-3">
                      <div className="flex items-center gap-2 mb-1"><Icon className={`w-4 h-4 ${INDICATOR_BG[col].split(' ')[1]}`} /><span className="text-xs text-muted-foreground"><UiLabel>{ind.label}</UiLabel></span></div>
                      <div className={`text-xl font-bold ${INDICATOR_VAL[col]}`}>{ind.value}<span className="text-xs font-normal text-muted-foreground ml-0.5"><UiLabel>{ind.unit}</UiLabel></span></div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base font-semibold flex items-center gap-2"><FeatureIcon name="errors" className="size-6 shrink-0"/><UiLabel>错题复习</UiLabel></CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <StatRow label={uiText("待复习错题")} value={uiText(`${profile.pendingErrors} 题`)} color="text-amber-600" />
                <StatRow label={uiText("顽固错题（重复出错≥2）")} value={uiText(`${profile.stubbornErrors} 题`)} color="text-red-600" />
                <StatRow label={uiText("错题订正完成")} value={indicators.find((i) => i.key === 'correctionRate') ? `${indicators.find((i) => i.key === 'correctionRate')!.value}%` : '0%'} color="text-emerald-600" />
                <Link href="/student/errors" className="inline-flex items-center gap-1 text-sm text-primary hover:text-teal-700 mt-2"><UiLabel>进入错题本复习</UiLabel> <ChevronRight className="w-3.5 h-3.5" /></Link>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* —— 能力画像 —— */}
      {tab === 'ability' && (
        <div className="space-y-4">
          <div className="grid gap-4 grid-cols-1 lg:grid-cols-3">
            <Card className="min-w-0 lg:col-span-2">
              <CardHeader className="pb-2"><CardTitle className="text-base font-semibold flex items-center gap-2"><FeatureIcon name="target" className="size-6 shrink-0"/><UiLabel>能力六维雷达</UiLabel></CardTitle></CardHeader>
              <CardContent className="pt-0"><div ref={radarRef} className="w-full h-72" /></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base font-semibold flex items-center gap-2"><FeatureIcon name="overview" className="size-6 shrink-0"/><UiLabel>知识掌握分层</UiLabel></CardTitle></CardHeader>
              <CardContent className="space-y-2.5">
                <div className="flex h-3 rounded-full overflow-hidden bg-slate-100">
                  <div style={{ width: `${pct(mt.mastered, mt.total)}%` }} className="bg-teal-500" />
                  <div style={{ width: `${pct(mt.good, mt.total)}%` }} className="bg-blue-500" />
                  <div style={{ width: `${pct(mt.weak, mt.total)}%` }} className="bg-amber-500" />
                  <div style={{ width: `${pct(mt.none, mt.total)}%` }} className="bg-red-400" />
                </div>
                {tierMeta.map((t) => (
                  <div key={t.key} className="flex items-center justify-between text-sm">
                    <span className="text-slate-600"><UiLabel>{t.label}</UiLabel></span>
                    <span className={`font-semibold ${t.color}`}>{mt[t.key]} <UiLabel>个</UiLabel></span>
                  </div>
                ))}
                <p className="text-xs text-muted-foreground pt-1"><UiLabel>覆盖</UiLabel> {mt.total} <UiLabel>个知识点</UiLabel></p>
              </CardContent>
            </Card>
          </div>
          <div className="grid gap-4 grid-cols-1 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base font-semibold flex items-center gap-2"><FeatureIcon name="graph" className="size-6 shrink-0"/><UiLabel>优势知识点 / 薄弱知识点</UiLabel></CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <KpList title={uiText("优势")} items={profile.strongTop3} color="text-primary" bar="bg-teal-400" />
                <KpList title={uiText("薄弱")} items={profile.weakTop10.slice(0, 5)} color="text-red-500" bar="bg-red-400" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base font-semibold flex items-center gap-2"><FeatureIcon name="course" className="size-6 shrink-0"/><UiLabel>课程掌握度对比</UiLabel></CardTitle></CardHeader>
              <CardContent className="pt-0">{profile.courseComparison.length ? <div ref={compareRef} className="w-full h-64" /> : <Empty text={uiText("暂无课程数据")} />}</CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* —— 学习行为 —— */}
      {tab === 'behavior' && (
        <div className="grid gap-4 grid-cols-1 lg:grid-cols-3">
          <Card className="min-w-0 lg:col-span-2">
            <CardHeader className="pb-2"><CardTitle className="text-base font-semibold flex items-center gap-2"><FeatureIcon name="clock" className="size-6 shrink-0"/><UiLabel>近 7 天学习时长</UiLabel></CardTitle></CardHeader>
            <CardContent className="pt-0">{profile.learningBehavior.weekMinutes > 0 ? <div ref={behaviorRef} className="w-full h-64" /> : <Empty text={uiText("本周暂无学习时长记录，打开一节学习材料后再看这里")} />}</CardContent>
          </Card>
          <div className="space-y-4">
            <Card>
              <CardContent className="p-5 space-y-3">
                <StatRow label={uiText("本周累计学习")} value={`${profile.learningBehavior.weekHours} 小时`} color="text-violet-700" />
                <StatRow label={uiText("已学材料进度均值")} value={`${profile.learningBehavior.materialProgress}%`} color="text-primary" />
                <StatRow label={uiText("已浏览学习材料")} value={`${profile.learningBehavior.materialsStudied} 份`} color="text-foreground" />
              </CardContent>
            </Card>
            <Card className="min-w-0 bg-muted/40">
              <CardContent className="p-5">
                <p className="text-sm text-slate-600 leading-relaxed">
                  <UiLabel>保持每日稳定学习节奏，集中攻克</UiLabel><b className="text-red-500">{mt.weak + mt.none} <UiLabel>个</UiLabel></b><UiLabel>薄弱/未学知识点，提升综合掌握率。</UiLabel>
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

  </>;
}
function KpList({ title, items, color, bar }: { title: string; items: Array<{ name: string; masteryRate: number }>; color: string; bar: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-slate-500 mb-1.5"><UiLabel>{title}</UiLabel></p>
      {items.length ? items.map((k, i) => (
        <div key={i} className="flex items-center gap-2 py-1">
          <span className="text-sm text-foreground flex-1 truncate">{k.name}</span>
          <div className="w-20 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${bar}`} style={{ width: `${k.masteryRate}%` }} /></div>
          <span className={`text-xs font-semibold w-9 text-right ${color}`}>{k.masteryRate}%</span>
        </div>
      )) : <p className="text-xs text-muted-foreground"><UiLabel>暂无</UiLabel></p>}
    </div>
  );
}

function pct(n: number, total: number) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, (n / total) * 100));
}


const INDICATOR_ICON_MAP: Record<string, React.FC<{ className?: string }>> = {
  'completionRate': Target, 'onTimeRate': Clock, 'avgScore': TrendingUp, 'correctionRate': CheckCircle2,
  'totalQuestions': BookOpen, 'weakPoints': AlertCircle,
};
const INDICATOR_COLOR_MAP: Record<string, string> = {
  'completionRate': 'teal', 'onTimeRate': 'blue', 'avgScore': 'amber', 'correctionRate': 'green',
  'totalQuestions': 'purple', 'weakPoints': 'red',
};
const INDICATOR_BG: Record<string, string> = {
  'teal': 'bg-teal-100 text-primary', 'blue': 'bg-blue-100 text-blue-600', 'amber': 'bg-amber-100 text-amber-600',
  'green': 'bg-emerald-100 text-emerald-600', 'red': 'bg-red-100 text-red-600', 'purple': 'bg-purple-100 text-purple-600',
  'slate': 'bg-slate-100 text-slate-600',
};
const INDICATOR_VAL: Record<string, string> = {
  'teal': 'text-teal-700', 'blue': 'text-blue-700', 'amber': 'text-amber-700',
  'green': 'text-emerald-700', 'red': 'text-red-700', 'purple': 'text-purple-700', 'slate': 'text-foreground',
};