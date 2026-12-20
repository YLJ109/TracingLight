'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useEffect, useRef, useState, memo } from 'react';
import { Maximize2, Minimize2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AsyncState } from '@/components/ui/async-state';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { Chart } from '@/components/chart';

interface DashData {
  updatedAt: string;
  cards: { totalStudents:number; totalTeachers:number; todayActive:number; completedTasks:number; pendingTasks:number; avgMastery:number; masteryPoints:number };
  submissionRate: number;
  masteryDist: { strongCount: number; mediumCount: number; weakCount: number };
  courseComparison: Array<{ name: string; avgMastery: number; kpCount: number }>;
  signHeatmap: Array<{ date:string; count:number }>;
  weakTopics: Array<{ name:string; course:string; avgMastery:number; count:number }>;
}

const axisLabel={color:'#b1bfd1'};
const splitLine={lineStyle:{color:'#29394e'}};
const tooltip={trigger:'axis',renderMode:'richText',confine:true} as const;
const tile='min-w-0 rounded-xl border border-slate-700/70 bg-slate-900 p-4';
const height='h-[clamp(150px,23vh,340px)]';

const TeachingMetrics=memo(function TeachingMetrics({data}:{data:DashData}) {
  const {cards,masteryDist:dist,courseComparison:courses,signHeatmap:days}=data;
  const bands=[
    {name:'已掌握',value:dist.strongCount},{name:'需加强',value:dist.mediumCount},{name:'薄弱',value:dist.weakCount},
  ];
  return <>
    <dl className={tile+' grid grid-cols-2 gap-y-3 sm:grid-cols-4 xl:grid-cols-7'}>
      {[
        ['在校学生',cards.totalStudents],['授课教师',cards.totalTeachers],['今日活跃',cards.todayActive],
        ['平均掌握度',cards.masteryPoints?cards.avgMastery+'%':'—'],['有批改记录的学生',data.submissionRate+'%'],
        ['已批改作业任务',cards.completedTasks],['待批改任务',cards.pendingTasks],
      ].map(([label,value])=><div className="px-2" key={label}>
        <dt className="text-xs text-slate-300"><UiLabel>{label}</UiLabel></dt>
        <dd className="mt-1 text-2xl font-semibold tabular-nums 2xl:text-3xl">{value}</dd>
      </div>)}
    </dl>
    <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
      <section className={tile}>
        <h2 className="font-medium"><UiLabel>知识点掌握度分布</UiLabel></h2>
        {cards.masteryPoints ? <Chart className={height} label={bands.map(b=>b.name+b.value+'条').join('，')} option={{
          tooltip:{trigger:'item',renderMode:'richText',confine:true},
          color:['#2dd4bf','#fbbf24','#fb7185'],
          legend:{orient:'horizontal',left:'center',bottom:0,itemGap:9,itemWidth:12,itemHeight:12,textStyle:axisLabel,
            formatter:name=>name+'   '+bands.find(b=>b.name===name)?.value},
          series:[{type:'pie',radius:['40%','60%'],center:['50%','36%'],label:{show:false},data:bands}],
        }}/> : <p className="py-8 text-slate-300"><UiLabel>暂无掌握度记录</UiLabel></p>}
      </section>
      <section className={tile}>
        <h2 className="font-medium"><UiLabel>各课程平均掌握度</UiLabel></h2>
        {!courses.length ? <p className="py-8 text-slate-300"><UiLabel>暂无课程数据</UiLabel></p> :
          <div className={height+' overflow-auto'}>
            <div className="h-full" style={{minHeight:36*courses.length+12}}>
              <Chart className="h-full" label={courses.map(c=>c.name+c.avgMastery+'%').join('，')} option={{
                tooltip,grid:{top:10,bottom:2,left:92,right:50},
                xAxis:{type:'value',max:100,axisLabel:{show:false},splitLine},
                yAxis:{type:'category',inverse:true,data:courses.map(c=>c.name),axisLabel:{...axisLabel,width:82,overflow:'truncate',interval:0},axisTick:{show:false}},
                series:[{type:'bar',barWidth:12,data:courses.map(c=>c.avgMastery),itemStyle:{color:'#2dd4bf',borderRadius:4},
                  label:{show:true,position:'right',formatter:'{c}%',color:'#e2e8f0'}}],
              }}/>
            </div>
          </div>}
      </section>
      <section className={tile}>
        <h2 className="font-medium"><UiLabel>近 7 天签到人数</UiLabel></h2>
        <Chart className={height} label={days.map(d=>d.date+' '+d.count+'人').join('，')} option={{
          tooltip,grid:{top:22,right:10,bottom:26,left:36},
          xAxis:{type:'category',data:days.map(d=>d.date),axisLabel},
          yAxis:{type:'value',minInterval:1,axisLabel,splitLine},
          series:[{type:'bar',data:days.map(d=>d.count),barMaxWidth:32,itemStyle:{color:'#60a5fa',borderRadius:4}}],
        }}/>
      </section>
      <section className={tile}>
        <h2 className="font-medium"><UiLabel>掌握度最低的知识点</UiLabel></h2>
        <ol className="mt-2 divide-y divide-slate-700 text-sm">
          {data.weakTopics.map((topic,i)=><li className="flex items-center gap-3 max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)_auto] max-sm:gap-y-1 py-1.5 tabular-nums 2xl:py-2.5" key={i}>
            <span className="text-slate-400">{i+1}</span>
            <span className="flex-1 truncate max-sm:whitespace-normal max-sm:break-words" title={topic.name}>{topic.name}</span>
            <span className="truncate text-slate-300 max-sm:col-start-2 max-sm:row-start-2">{topic.course} · {topic.count} <UiLabel>条</UiLabel></span>
            <strong className="w-11 text-right text-amber-300 max-sm:col-start-3 max-sm:row-start-1">{topic.avgMastery}%</strong>
          </li>)}
        </ol>
        {!data.weakTopics.length && <p className="py-8 text-slate-300"><UiLabel>暂无知识点记录</UiLabel></p>}
      </section>
    </div>
  </>;
});

export default function AdminDashboardPage() {
  const uiText=useUiText();
  const {data,error,refresh}=useWorkspaceData<{data:DashData}>('/api/admin/dashboard',30000);
  const dash=useRef<HTMLDivElement>(null);
  const [full,setFull]=useState(false);
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    const update=()=>setFull(document.fullscreenElement===dash.current);
    document.addEventListener('fullscreenchange',update);
    return ()=>document.removeEventListener('fullscreenchange',update);
  },[]);
  async function toggle() {
    setNotice('');
    try {
      if (full) await document.exitFullscreen();
      else await dash.current?.requestFullscreen();
    } catch {setNotice('无法切换全屏，请检查浏览器权限或按 Esc 退出');}
  }
  return <div ref={dash} className="space-y-4 overflow-auto rounded-xl bg-slate-950 p-4 text-slate-100 fullscreen:rounded-none">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="text-xl font-semibold"><UiLabel>溯光 · 教学数据大屏</UiLabel></h1>
        <span className="text-xs text-slate-300">{data && new Date(data.data.updatedAt).toLocaleTimeString('zh-CN')} <UiLabel>更新 · 每 30 秒刷新</UiLabel></span>
      </div>
      <div className="flex gap-2">
        <Button variant="ghost" onClick={refresh}><RefreshCw/><UiLabel>刷新</UiLabel></Button>
        <Button onClick={toggle}>{full?<><Minimize2/><UiLabel>退出全屏</UiLabel></>:<><Maximize2/><UiLabel>全屏</UiLabel></>}</Button>
      </div>
    </header>
    {notice && <p role="alert"><UiLabel>{notice}</UiLabel></p>}
    {error?<AsyncState state="error" error={uiText(error)} onRetry={refresh}/>: data?<TeachingMetrics data={data.data}/>:<AsyncState state="loading"/>}
  </div>;
}
