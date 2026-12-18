import { Label as UiLabel } from '@/i18n/locale';
import { taskSurface } from '@/features/learning/student-task-styles';
import { cn } from '@/lib/utils';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { initChart } from '@/lib/echarts-utils';
import { Button } from '@/components/ui/button';
import { MetricStrip } from '@/components/ui/workspace';
import type { RecommendData } from './topics';

export function Analysis({data}:{data:RecommendData}) {
  const [expanded,setExpanded]=useState(false);
  const radarRef=useRef<HTMLDivElement>(null);
  const trendRef=useRef<HTMLDivElement>(null);
  const courseRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const charts:ReturnType<typeof initChart>[]=[];
    function chartAt(node:HTMLDivElement) {
      const chart=initChart(node);
      charts.push(chart);
      return chart;
    }
    const tooltip={confine:true,renderMode:'richText'};
    if(courseRef.current) {
      const courses=[...data.courseComparison].sort((a,b)=>b.avgMastery-a.avgMastery);
      chartAt(courseRef.current).setOption({
        grid:{left:90,right:42,top:10,bottom:8},
        xAxis:{type:'value',min:0,max:100,show:false},
        yAxis:{type:'category',inverse:true,data:courses.map(c=>c.shortName||c.name),
          axisLine:{show:false},axisTick:{show:false},axisLabel:{width:78,overflow:'truncate'}},
        series:[{type:'bar',barWidth:10,showBackground:true,backgroundStyle:{borderRadius:5,color:'#eef2ff'},
          itemStyle:{borderRadius:5,color:'#4f46e5'},label:{show:true,position:'right',formatter:'{c}%'},
          data:courses.map(c=>({value:c.avgMastery,tooltip:{formatter:()=>c.name+'\n掌握度 '+c.avgMastery+'%  ·  '+c.kpCount+' 个知识点  ·  '+c.errorCount+' 道错题'}}))}],
        tooltip,
      });
    }
    if(expanded && radarRef.current) {
      chartAt(radarRef.current).setOption({
        tooltip,
        radar:{radius:'52%',nameGap:6,indicator:data.radarData.map(r=>({name:r.label,max:100})),
          axisName:{color:'#475569',fontSize:11},splitArea:{areaStyle:{color:['#fff','#f8fafc']}}},
        series:[{type:'radar',itemStyle:{color:'#4f46e5'},areaStyle:{opacity:0.12},
          data:[{value:data.radarData.map(r=>r.score),name:'能力画像'}]}],
      });
    }
    if(expanded && trendRef.current) {
      chartAt(trendRef.current).setOption({
        tooltip:{...tooltip,trigger:'axis'},
        grid:{left:32,right:24,top:20,bottom:28},
        xAxis:{type:'category',data:data.trendData.map(d=>d.date),axisLabel:{hideOverlap:true}},
        yAxis:{type:'value',min:0,max:100},
        series:[{type:'line',name:'作业得分率 (%)',itemStyle:{color:'#4f46e5'},symbolSize:7,
          data:data.trendData.map(d=>d.mastery),areaStyle:{opacity:0.06}}],
      });
    }
    const observer=new ResizeObserver(()=>charts.forEach(chart=>chart.resize()));
    charts.forEach(chart=>observer.observe(chart.getDom()));
    return ()=>{observer.disconnect();charts.forEach(chart=>chart.dispose());};
  },[data,expanded]);

  return <section className={cn(taskSurface,"min-w-0 p-4")}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-semibold"><FeatureIcon name="chart" className="size-6"/><UiLabel>课程掌握度</UiLabel></h2>
      <Button asChild size="sm" variant="link"><Link href="/student/overview"><UiLabel>我的学情</UiLabel></Link></Button>
    </div>
    {data.courseComparison.length>0 && <div className="max-h-64 overflow-y-auto">
      <div role="img" aria-label={data.courseComparison.map(c=>c.name+' '+c.avgMastery+'%').join('，')}
        ref={courseRef} style={{height:Math.max(72,36*data.courseComparison.length+18)}}/>
    </div>}
    <button className="mt-2 flex min-h-11 w-full flex-wrap items-center gap-x-2 border-t pt-2 text-left text-sm font-medium"
      onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded}>
      <UiLabel>学情分析</UiLabel> <span className="text-xs font-normal text-muted-foreground"><UiLabel>能力雷达 · 成绩趋势</UiLabel></span>
      <ChevronDown className={'ml-auto size-4 '+(expanded?'rotate-180':'')}/>
    </button>
    {expanded && <div className="mt-3 space-y-3">
      <MetricStrip items={[
        {label:'综合掌握度',value:data.knowledgeMastery.length?data.overallMastery+'%':'—'},
        {label:'已掌握知识点',value:data.strongCount},{label:'需加强知识点',value:data.mediumCount},
        {label:'薄弱知识点',value:data.weakCount},{label:'累计错题',value:data.totalErrors}
      ]}/>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0"><h3 className="text-sm font-medium"><UiLabel>能力雷达</UiLabel></h3><div ref={radarRef} className="h-60"/></div>
        <div className="min-w-0"><h3 className="text-sm font-medium"><UiLabel>成绩趋势</UiLabel></h3>
          {data.trendData.length?<div ref={trendRef} className="h-60"/>:<p className="py-6 text-sm text-muted-foreground"><UiLabel>暂无已公布的作业成绩</UiLabel></p>}
        </div>
      </div>
    </div>}
  </section>;
}
