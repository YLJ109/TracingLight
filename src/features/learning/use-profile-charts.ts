import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { initChart } from '@/lib/echarts-utils';

export interface Archive {
  student: { real_name?: string; avatar_url?: string | null; student_level?: string; classRank?: number | null; classTotal?: number | null; className?: string; majorName?: string; courseCount?: number };
  courses: Array<{ id: number; name: string }>;
  avgMastery: number;
  indicators: Array<{ key: string; label: string; value: number; unit?: string; color?: string; icon?: string; trend?: string }>;
  masteryTiers: { total: number; mastered: number; good: number; weak: number; none: number };
  weakTop10: Array<{ name: string; masteryRate: number; priority?: string }>;
  strongTop3: Array<{ name: string; masteryRate: number }>;
  pendingErrors: number;
  stubbornErrors: number;
  errorData: { errorTypeDistribution: Array<{ errorType: string; errorTypeLabel: string; count: number; percentage: number }>; totalErrors: number };
  radarData: Array<{ key: string; label: string; icon: string; score: number }>;
  trendData: Array<{ week: string; avgScore: number }>;
  courseComparison: Array<{ courseId: number; name: string; shortName: string; avgMastery: number; kpCount: number; errorCount: number }>;
  learningBehavior: { weekMinutes: number; weekHours: number; materialProgress: number; days: Array<{ date: string; seconds: number }>; materialsStudied: number };
  stability: { scoreStd: number; level: string; carelessRatio: number; judgedAssignments: number };
  growthTimeline: Array<{ type: string; title: string; desc: string; ts: string }>;
  examPerformance?: { examCount: number; examAvgPercent: number | null; examList: Array<{ exam_id: number; title: string; score: number | null; full: number | null; percent: number | null; pending_subjective: number; wrong: number; submitted_at: string | null }> };
  courseData: { courseName: string; avgScore: number; completedCount: number; avgMastery: number; weakKps: Array<{ name: string; masteryRate: number }>; trend: Array<{ week: string; avgScore: number }> } | null;
}

function observeChart(chart: ReturnType<typeof initChart>) {
  const observer = new ResizeObserver(()=>chart.resize());
  observer.observe(chart.getDom());
  return ()=>{
    observer.disconnect();
    chart.dispose();
  };
}

export function useProfileCharts(profile:Archive|null,tab:string) {
  const radarRef = useRef<HTMLDivElement>(null);
  const trendRef = useRef<HTMLDivElement>(null);
  const compareRef = useRef<HTMLDivElement>(null);
  const pieRef = useRef<HTMLDivElement>(null);
  const behaviorRef = useRef<HTMLDivElement>(null);

  // 能力雷达（六维）
  useEffect(() => {
    if (tab !== 'ability' || !profile?.radarData || !radarRef.current) return;
    const chart = initChart(radarRef.current);
    const rd = profile.radarData;
    chart.setOption({
      tooltip: { backgroundColor: '#fff', borderColor: '#e2e8f0', textStyle: { color: '#334155' }, extraCssText: 'border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,0.08);' },
      radar: { center: ['50%', '50%'], radius: '51%', nameGap: 6, indicator: rd.map((r) => ({ name: r.label, max: 100 })), axisName: { color: '#475569', fontSize: 11 }, splitArea: { areaStyle: { color: ['#f8fafc', '#f1f5f9'] } }, splitLine: { lineStyle: { color: '#e2e8f0' } } },
      series: [{
        type: 'radar', data: [{ value: rd.map((r) => r.score), name: '能力', areaStyle: { color: 'rgba(79,70,229,0.18)' }, lineStyle: { color: '#4f46e5', width: 2 }, itemStyle: { color: '#4f46e5' }, symbol: 'circle', symbolSize: 5 }],
      }],
    });
    return observeChart(chart);
  }, [profile, tab]);

  // 成绩趋势 line
  useEffect(() => {
    if (tab !== 'homework' || !profile?.trendData || !trendRef.current) return;
    const chart = initChart(trendRef.current);
    const td = profile.trendData;
    chart.setOption({
      tooltip: { trigger: 'axis', backgroundColor: '#fff', borderColor: '#e2e8f0', textStyle: { color: '#334155' }, extraCssText: 'border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,0.08);' },
      grid: { left: '3%', right: '4%', bottom: '8%', top: '8%', containLabel: true },
      xAxis: { type: 'category', data: td.map((t) => t.week), axisLine: { lineStyle: { color: '#e2e8f0' } }, axisTick: { show: false }, axisLabel: { color: '#64748b', fontSize: 11 } },
      yAxis: { type: 'value', min: 0, max: 100, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: '#64748b', fontSize: 11 }, splitLine: { lineStyle: { color: '#f1f5f9' } } },
      series: [{ name: '成绩', type: 'line', data: td.map((t) => t.avgScore), smooth: false, showAllSymbol:true, symbol: 'circle', symbolSize: 7, lineStyle: { width: 3, color: '#4f46e5' }, itemStyle: { color: '#4f46e5' }, areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: 'rgba(79,70,229,0.15)' }, { offset: 1, color: 'rgba(79,70,229,0)' }]) } }],
    });
    return observeChart(chart);
  }, [profile, tab]);

  // 错因环形 pie
  useEffect(() => {
    if (tab !== 'homework' || !profile?.errorData?.errorTypeDistribution || !pieRef.current) return;
    const chart = initChart(pieRef.current);
    const dist = new Map<string,number>();
    for (const row of profile.errorData.errorTypeDistribution) {
      dist.set(row.errorTypeLabel,(dist.get(row.errorTypeLabel) ?? 0)+row.count);
    }
    chart.setOption({
      tooltip: { trigger: 'item', formatter: '{b}: {c} 题 ({d}%)', backgroundColor: '#fff', borderColor: '#e2e8f0', textStyle: { color: '#334155' } },
      color:['#4f46e5','#557aa7','#d29747','#8776b7','#55a698','#b76270','#64748b'],
      legend: { type:'scroll', orient: 'horizontal', left: 'center', bottom: 0, textStyle: { fontSize: 11, color: '#64748b' } },
      series: [{
        type: 'pie', radius: ['45%', '70%'], center: ['50%', '44%'], avoidLabelOverlap: true,
        itemStyle: { borderRadius: 6, borderColor: '#fff', borderWidth: 2 },
        label: { show: false }, emphasis: { label: { show: true, fontSize: 12, fontWeight: 'bold', formatter: '{b}: {c} 题' } },
        data: Array.from(dist,([name,value])=>({name,value})),
      }],
    });
    return observeChart(chart);
  }, [profile, tab]);

  // 近7天学习时长 bar
  useEffect(() => {
    if (tab !== 'behavior' || !profile?.learningBehavior || !behaviorRef.current) return;
    const chart = initChart(behaviorRef.current);
    const lb = profile.learningBehavior;
    const days = lb.days.map((d) => d.date.slice(5));
    const mins = lb.days.map((d) => Math.round(d.seconds / 60));
    chart.setOption({
      tooltip: { trigger: 'axis', confine:true, formatter: '{b}<br/>{c} 分钟', backgroundColor: '#fff', borderColor: '#e2e8f0', textStyle: { color: '#334155' } },
      grid: { left: '3%', right: '4%', bottom: '8%', top: '8%', containLabel: true },
      xAxis: { type: 'category', data: days, axisLine: { lineStyle: { color: '#e2e8f0' } }, axisTick: { show: false }, axisLabel: { color: '#64748b', fontSize: 11 } },
      yAxis: { type: 'value', name: '分钟', nameTextStyle: { fontSize: 11, color: '#64748b' }, splitLine: { lineStyle: { color: '#f1f5f9' } }, axisLabel: { fontSize: 11, color: '#64748b' } },
      series: [{ type: 'bar', data: mins, barWidth: 22, itemStyle: { borderRadius: [6, 6, 0, 0], color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: '#8b5cf6' }, { offset: 1, color: '#a78bfa' }]) }, label: { show: true, position: 'top', color: '#7c3aed', fontSize: 10 } }],
    });
    return observeChart(chart);
  }, [profile, tab]);

  // 课程对比 bar
  useEffect(() => {
    if (tab !== 'ability' || !profile?.courseComparison || !compareRef.current) return;
    const chart = initChart(compareRef.current);
    const cd = profile.courseComparison;
    chart.setOption({
      tooltip: { trigger: 'axis', backgroundColor: '#fff', borderColor: '#e2e8f0', textStyle: { color: '#334155' }, extraCssText: 'border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,0.08);', confine:true, formatter: (params: Array<{name:string;value:number;dataIndex:number}>) => { const p = params[0]; return `<strong>${echarts.format.encodeHTML(p.name)}</strong><br/>掌握度：${p.value}%<br/>知识点：${cd[p.dataIndex].kpCount} 个<br/>错题：${cd[p.dataIndex].errorCount} 题`; } },
      grid: { left: '3%', right: '4%', bottom: '8%', top: '8%', containLabel: true },
      xAxis: { type: 'category', data: cd.map((c) => c.shortName), axisLabel: { width: 70, overflow: 'truncate', hideOverlap: true, fontSize: 12, color: '#64748b', fontWeight: 500 }, axisTick: { show: false }, axisLine: { lineStyle: { color: '#e2e8f0' } } },
      yAxis: { type: 'value', min: 0, max: 100, splitLine: { lineStyle: { color: '#f1f5f9' } }, axisLabel: { fontSize: 11, color: '#64748b' } },
      series: [{ name: '掌握度', type: 'bar', data: cd.map((c) => c.avgMastery), itemStyle: { borderRadius: [6, 6, 0, 0], color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: '#4f46e5' }, { offset: 1, color: '#818cf8' }]) }, barWidth: 28, label: { show: true, position: 'top', color: '#475569', fontSize: 11, fontWeight: 600, formatter: '{c}%' } }],
    });
    return observeChart(chart);
  }, [profile, tab]);
  return {radarRef,trendRef,compareRef,pieRef,behaviorRef};
}
