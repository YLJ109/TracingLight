import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { Chart } from '@/components/chart';
import { ChoiceField } from '@/components/ui/workspace';
import { Card,CardHeader,CardTitle,CardDescription,CardContent } from '@/components/ui/card';
import { TabsContent } from '@/components/ui/tabs';
import type { Analytics } from './types';

const dimensions=[
  ['knowledgeAccuracy','知识准确性'],['logicCompleteness','逻辑完整性'],['expressionClarity','表达条理性'],
  ['expansionAbility','拓展能力'],['completionRate','作业完成率'],['errorResolutionRate','错题解决率'],
];
const colors=['#08786f','#5274bb','#bc791b','#be5066'];

function Radar({students}:{students:Analytics['students']}) {
  const uiText=useUiText();
  const [selection,setSelection]=useState('all');
  const [scale,setScale]=useState('100');
  const selected=students.find(s=>String(s.id)===selection);
  if (!students.length) return <p className="py-8 text-center text-sm text-muted-foreground"><UiLabel>当前范围暂无学生</UiLabel></p>;
  const rows=selected?[selected]:students;
  return <>
    <div className="flex flex-wrap items-center gap-2">
    <ChoiceField label={uiText("雷达图学生")} className="w-full sm:w-52" value={selected?selection:'all'} onChange={setSelection}
      options={[{value:'all',label:'全部学生'},...students.map(s=>({value:String(s.id),label:s.name}))]}/>
    <ChoiceField label={uiText("能力分值口径")} className="w-full sm:w-48" value={scale} onChange={setScale}
      options={[{value:'100',label:'能力分值 · 百分制'},{value:'10',label:'历史数据 · 十分制'}]}/>
    </div>
    <Chart id="radar-chart" label={uiText("六维能力雷达图")} className="h-96" option={{
      color:colors,tooltip:{trigger:'item',renderMode:'richText'},
      legend:{type:'scroll',bottom:0},radar:{indicator:dimensions.map(([,name])=>({name:uiText(name),max:100})),
        radius:'57%',center:['50%','45%'],axisName:{color:'#536774'}},
      media:[{query:{maxWidth:470},option:{radar:{radius:'47%'}}}],
      series:[{type:'radar',symbolSize:4,data:rows.map(s=>({name:s.name,value:dimensions.map(([key],i)=>i<4&&scale==='10'?Math.min(100,s.radarData[key]*10):s.radarData[key])}))}],
    }}/>
  </>;
}

function Mastery({students,heatmapData}:Analytics) {
  const uiText=useUiText();
  const ids=new Map(students.map((s,i)=>[s.id,i]));
  const topics=Array.from(new Map(heatmapData.map(h=>[h.kpId,h.kpName])));
  const index=new Map(topics.map(([id],i)=>[id,i]));
  const rows=heatmapData.flatMap(h=>{
    const y=ids.get(h.studentId);
    return y==null?[]:[[index.get(h.kpId)!,y,Math.round(h.mastery)]];
  });
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted-foreground"><UiLabel>当前范围暂无掌握度记录</UiLabel></p>;
  return <Chart id="heatmap-chart" label={uiText("学生知识点掌握度百分比")} className="h-[28rem]" option={{
    tooltip:{position:'top',renderMode:'richText'},
    grid:{top:12,right:40,bottom:125,left:76},
    xAxis:{type:'category',data:topics.map(([,name])=>name),axisLabel:{rotate:35,width:88,overflow:'truncate'}},
    yAxis:{type:'category',data:students.map(s=>s.name),axisLabel:{width:64,overflow:'truncate'}},
    dataZoom:[
      {type:'slider',xAxisIndex:0,bottom:28,height:18,startValue:0,endValue:Math.min(topics.length-1,11),showDetail:false},
      {type:'slider',yAxisIndex:0,right:4,width:16,startValue:0,endValue:Math.min(students.length-1,10),showDetail:false},
    ],
    visualMap:{min:0,max:100,show:false,inRange:{color:['#f5b7af','#fce6ba','#8dd6c1']}},
    series:[{type:'heatmap',data:rows,label:{show:true,color:'#183642',fontSize:11},itemStyle:{borderColor:'#fff',borderWidth:2}}],
    media:[{query:{maxWidth:560},option:{dataZoom:[{endValue:Math.min(topics.length-1,4)},{}]}}],
  }}/>;
}

function Trend({trendData:t}:Analytics) {
  const uiText=useUiText();
  const series=[['班级平均',t.classAvg],['学霸层',t.topLayer],['中等层',t.mediumLayer],['提升层',t.weakLayer]] as const;
  if (!t.weeks.length) return <p className="py-10 text-center text-sm text-muted-foreground"><UiLabel>当前范围暂无已批改的作业</UiLabel></p>;
  return <Chart id="trend-chart" className="h-96" label={uiText("按作业截止时间排列的得分率")} option={{
    color:colors,tooltip:{trigger:'axis',renderMode:'richText'},legend:{type:'scroll',top:0},
    grid:{left:50,right:20,top:56,bottom:84},
    xAxis:{type:'category',data:t.weeks,axisLabel:{width:104,overflow:'truncate',hideOverlap:true}},
    yAxis:{type:'value',max:100,min:0,axisLabel:{formatter:'{value}%'}},
    dataZoom:t.weeks.length>6?[{type:'slider',bottom:10,height:20,showDetail:false,startValue:t.weeks.length-6,endValue:t.weeks.length-1}]:[],
    series:series.map(([name,data])=>({type:'line',name:uiText(name),data,symbolSize:7,lineStyle:{width:name==='班级平均'?3:2}})),
  }}/>;
}

export function DashboardCharts({data}:{data:Analytics}) {
  return <>
    <TabsContent value="heatmap"><Card>
      <CardHeader><CardTitle><UiLabel>知识点掌握热力图</UiLabel></CardTitle><CardDescription><UiLabel>掌握度以百分比显示，颜色越绿表示掌握度越高。拖动滑块查看更多。</UiLabel></CardDescription></CardHeader>
      <CardContent><Mastery {...data}/></CardContent>
    </Card></TabsContent>
    <TabsContent value="radar"><Card>
      <CardHeader><CardTitle><UiLabel>六维能力雷达图</UiLabel></CardTitle></CardHeader>
      <CardContent><Radar students={data.students}/></CardContent>
    </Card></TabsContent>
    <TabsContent value="trend"><Card>
      <CardHeader><CardTitle><UiLabel>班级成绩趋势</UiLabel></CardTitle>
        <CardDescription><UiLabel>按作业截止时间排列，纵轴为得分率。</UiLabel><UiLabel>{data.trendData.weeks.length===1?'目前仅有一次作业成绩。':'无批改记录的分层留空。'}</UiLabel></CardDescription>
      </CardHeader>
      <CardContent><Trend {...data}/></CardContent>
    </Card></TabsContent>
  </>;
}
