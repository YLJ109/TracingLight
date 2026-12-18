'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpRight, Download } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { AsyncState } from '@/components/ui/async-state';
import { ChoiceField, PageFrame, Pager, SearchField } from '@/components/ui/workspace';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { QUESTION_TYPE_LABELS } from '@/lib/labels';
import { Panel } from '@/features/admin/panel';

interface Stats {
  totalUsers:number; totalCourses:number; totalClasses:number; totalAssignments:number; totalExams:number;
  totalQuestions:number; roleCount:Record<string,number>; typeCount:Record<string,number>;
}

function Breakdown({title,icon,counts,names}:{title:string;icon:'people'|'bank';counts:Record<string,number>;names:Record<string,string>}) {
  const uiText=useUiText();
  const groups=new Map<string,number>();
  for (const [key,n] of Object.entries(counts)) {
    const name=names[key]??key;
    groups.set(name,(groups.get(name)??0)+n);
  }
  const rows=[...groups].sort((a,b)=>b[1]-a[1]);
  const total=rows.reduce((sum,[,n])=>sum+n,0);
  return <Panel title={title} icon={icon} aside={uiText('合计')+' '+total}>
    <div className="px-4 py-2 text-sm md:px-5">
      {!total && <p className="py-3 text-muted-foreground"><UiLabel>暂无记录</UiLabel></p>}
      {rows.map(([name,n])=><div key={name} className="grid grid-cols-[4rem_minmax(0,1fr)_3rem_3.5rem] items-center gap-2 py-2.5 tabular-nums">
        <span className="break-all font-medium">{uiText(name)}</span>
        <div className="h-2.5 rounded-full bg-primary/10"><div className="h-full rounded-full bg-primary/85" style={{width:(100*n/total)+'%'}}/></div>
        <b className="break-all text-right text-[15px] font-semibold">{n}</b>
        <span className="text-right text-xs text-muted-foreground">{(100*n/total).toFixed(1)}%</span>
      </div>)}
    </div>
  </Panel>;
}

const dimensions = {feature:'功能',course:'课程',account:'账号'};
type Dimension = keyof typeof dimensions;
type UsageRow = {label:string;calls:number;priced:number;cost:number|null;input:number|null;output:number|null};
type RecentUsage = Record<Dimension,UsageRow[]>;

function UsageGroups({recent}:{recent:RecentUsage}) {
  const uiText=useUiText();
  const [dimension,setDimension]=useState<Dimension>('feature');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const rows=recent[dimension].filter(r=>r.label.toLowerCase().includes(query.toLowerCase().trim()));
  const current=Math.min(page,Math.ceil(rows.length/6)||1);
  return <section aria-label={uiText("近 30 天费用明细")} className="border-b">
    <div className="flex flex-wrap items-center gap-2 px-4 py-3">
      <h3 className="mr-auto text-sm font-medium"><UiLabel>近 30 天费用明细</UiLabel></h3>
      <a href="/api/admin/overview?view=usage-statement" download
        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-primary hover:bg-accent">
        <Download size={15}/><UiLabel>导出用量对账表</UiLabel>
      </a>
      <ChoiceField label={uiText("统计维度")} value={dimension} className="w-28"
        options={Object.entries(dimensions).map(([value,name])=>({value,label:'按'+name}))}
        onChange={value=>{setDimension(value as Dimension);setQuery('');setPage(1);}}/>
      <SearchField className="w-full sm:w-52" value={query} placeholder={uiText('搜索'+dimensions[dimension])}
        onChange={event=>{setQuery(event.target.value);setPage(1);}}/>
    </div>
    <ul className="divide-y px-4 text-sm tabular-nums">
      {rows.slice((current-1)*6,current*6).map((row,i)=><li key={i}
        className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[1fr_9rem_12rem_8rem]">
        <span className="min-w-0 break-all font-medium"><UiLabel>{row.label}</UiLabel></span>
        <span className="text-right text-xs text-muted-foreground">{row.calls} <UiLabel>次 · 已计价</UiLabel> {row.priced} <UiLabel>次</UiLabel></span>
        <span className="text-xs text-muted-foreground sm:text-right"><UiLabel>输入</UiLabel> {row.input??'—'} <UiLabel>· 输出</UiLabel> {row.output??'—'}</span>
        <span className="text-right">{row.cost===null?'—':'¥'+row.cost.toFixed(5)}</span>
      </li>)}
    </ul>
    {!rows.length && <p className="px-4 pb-3 text-sm text-muted-foreground"><UiLabel>{query?'没有匹配项':'最近 30 天暂无数据'}</UiLabel></p>}
    {rows.length>6 && <div className="px-4 py-2"><Pager page={current} size={6} total={rows.length} onChange={setPage}/></div>}
    <p className="px-4 pb-3 text-xs leading-5 text-muted-foreground"><UiLabel>按调用时的功能和账号统计。无来源记录、跨课程任务或来源已删除时，相应维度显示未归属。</UiLabel></p>
  </section>;
}

function Usage() {
  const uiText=useUiText();
  const {data,error,refresh}=useWorkspaceData<{
    bytes:number; pricingReady:boolean; recent:RecentUsage;
    rows:{day:string;calls:number;cost:number|null;priced:number;bytes:number}[];
    today:{dailyCost:number;dailyCalls:number;calls:number;spent:number;unpriced:number;state:'normal'|'warning'|'blocked'};
    models:{name:string;calls:number;input:number|null;cacheHit:number|null;output:number|null;cost:number|null}[];
  }>('/api/admin/overview?view=usage',60000);
  if(error)return <AsyncState state="error" error={uiText(error)} onRetry={refresh}/>;
  if(!data)return <AsyncState state="loading"/>;
  const {today,models}=data;
  return <Panel title={uiText("模型调用与存储")} icon="ai" aside={'当前数据库 '+(data.bytes/1048576).toFixed(2)+' MiB'}>
    <div className="space-y-2 border-b px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="font-medium"><UiLabel>今日用量</UiLabel></strong>
        <Link href="/admin/settings#ai_daily_cost" className="inline-flex min-h-9 items-center gap-1 rounded-full bg-accent px-3 font-semibold text-accent-foreground hover:bg-primary/15 max-sm:min-h-11"><UiLabel>设置预算</UiLabel><ArrowUpRight size={14}/></Link>
      </div>
      {today.state!=='normal' && <p role="alert" className={today.state==='blocked'?'text-destructive':'text-amber-700'}>
        <UiLabel>{today.state==='blocked'?'今日 AI 额度已用完，新请求已暂停':'今日 AI 用量已达到预算的 80%'}</UiLabel>
      </p>}
      <div className="flex flex-wrap gap-x-6 gap-y-2 tabular-nums">
        <span><UiLabel>已记录</UiLabel> {today.calls} <UiLabel>次</UiLabel><UiLabel>{today.dailyCalls>0?' / '+today.dailyCalls+' 次':''}</UiLabel></span>
        <span><UiLabel>预估</UiLabel> {today.unpriced && today.unpriced===today.calls?'—':'¥'+today.spent.toFixed(5)}
          {today.dailyCost>0?' / ¥'+today.dailyCost.toFixed(2):''}</span>
        {!today.dailyCalls && !today.dailyCost && <span className="text-muted-foreground"><UiLabel>未设预算</UiLabel></span>}
      </div>
      {today.dailyCost>0 && !data.pricingReady && <p role="alert" className="text-sm text-amber-700"><UiLabel>当前模型未完整计价，费用上限无法覆盖新增调用。请核对计价模型和两项单价，或设置次数上限。</UiLabel></p>}
      {today.unpriced>0 && <p className="text-xs text-amber-700">{today.unpriced} <UiLabel>次未计价，未包含在费用估算中。请检查模型名称、单价和返回用量。</UiLabel></p>}
      {models.length>0 && <details>
        <summary className="cursor-pointer text-primary"><UiLabel>按模型查看 Token</UiLabel></summary>
        <ul className="mt-1 divide-y">{models.map(row=><li key={row.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 tabular-nums">
          <span className="mr-auto break-all font-medium">{row.name}</span>
          <span>{row.calls} <UiLabel>次</UiLabel></span><span><UiLabel>输入</UiLabel> {row.input??'—'}</span><span><UiLabel>输出</UiLabel> {row.output??'—'}</span>
          {row.cacheHit!=null && <span><UiLabel>缓存命中</UiLabel> {row.cacheHit}</span>}
          <span><UiLabel>{row.cost===null?'未计价':'¥'+row.cost.toFixed(5)}</UiLabel></span>
        </li>)}</ul>
      </details>}
    </div>
    {data.rows.length>0 && <UsageGroups recent={data.recent}/>}
    <p className="px-4 py-3 text-xs leading-5 text-muted-foreground"><UiLabel>北京时间每日零点重置。最近 30 个有记录的日期仅汇总已记录用量，实际费用以服务商账单为准。</UiLabel></p>
    {!data.rows.length ? <p className="px-4 pb-4 text-sm"><UiLabel>暂无调用记录</UiLabel></p> :
      <Table>
        <TableHeader><TableRow>{['日期','调用次数','已计价','预估费用','采样峰值'].map(label=><TableHead key={label}><UiLabel>{label}</UiLabel></TableHead>)}</TableRow></TableHeader>
        <TableBody>{data.rows.map(r=><TableRow key={r.day}>
          <TableCell>{r.day}</TableCell><TableCell>{r.calls}</TableCell><TableCell>{r.priced}</TableCell>
          <TableCell><UiLabel>{r.cost===null?'暂无计价':'¥'+r.cost.toFixed(5)}</UiLabel></TableCell>
          <TableCell>{(r.bytes/1048576).toFixed(2)} MiB</TableCell>
        </TableRow>)}</TableBody>
      </Table>}
  </Panel>;
}

export default function Overview() {
  const uiText=useUiText();
  const {data,error,refresh}=useWorkspaceData<{data:{stats:Stats}}>('/api/admin/overview');
  if(error) return <AsyncState state="error" error={uiText(error)} onRetry={refresh}/>;
  if(!data) return <AsyncState state="loading"/>;
  const stats=data.data.stats;
  const metrics=[
    {icon:'people',label:'用户',value:stats.totalUsers},{icon:'org',label:'班级',value:stats.totalClasses},
    {icon:'course',label:'课程',value:stats.totalCourses},{icon:'bank',label:'有效题目',value:stats.totalQuestions},
    {icon:'work',label:'作业',value:stats.totalAssignments},{icon:'exam',label:'考试',value:stats.totalExams},
  ] as const;
  return <PageFrame className="md:space-y-5 [&_section:has(>header)]:rounded-[18px] [&_section:has(>header)]:border-primary/10 [&_section:has(>header)]:shadow-[0_5px_18px_rgba(20,97,88,0.055)] [&_header_h2]:text-[17px] [&_header_h2]:font-bold [&_header>div]:rounded-full [&_header>div]:bg-accent [&_header>div]:px-2.5 [&_header>div]:py-1 [&_header>div]:font-medium [&_header>div]:text-accent-foreground md:[&_header]:px-5 md:[&_header_h2]:text-lg md:[&_header_h2_svg]:size-7">
    <dl aria-label={uiText("平台概况")} className="grid min-w-0 grid-cols-3 gap-y-4 rounded-[20px] border border-primary/10 bg-card py-4 shadow-[0_5px_18px_rgba(20,97,88,0.055)] md:grid-cols-6 md:divide-x md:divide-primary/10 md:py-5">
      {metrics.map(({icon,label,value})=><div key={label} className="min-w-0 px-1 text-center">
        <dt className="flex flex-col items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground sm:text-sm lg:flex-row lg:gap-2">
          <FeatureIcon name={icon} className="size-6 md:size-7"/><UiLabel>{label}</UiLabel>
        </dt>
        <dd className="mt-1 break-all text-[22px] font-bold leading-tight tracking-tight tabular-nums md:mt-2 md:text-3xl">{value}</dd>
      </div>)}
    </dl>
    <div className="grid items-start gap-4 md:grid-cols-2 md:gap-5">
      <div className="space-y-4 md:space-y-5">
        <Breakdown title={uiText("用户角色分布")} icon="people" counts={stats.roleCount} names={{teacher:'教师',student:'学生',admin:'管理员'}}/>
        <Link className="flex items-center gap-3 rounded-[18px] border border-primary/10 bg-linear-to-r from-[#d9f7ee] to-[#edf9f8] p-4 transition-colors hover:border-primary/30 focus-visible:ring-2 md:p-5 dark:from-primary/15 dark:to-primary/5" href="/admin/dashboard">
          <FeatureIcon name="monitor" className="size-6 md:size-7"/>
          <span className="mr-auto text-[17px] font-bold md:text-lg"><UiLabel>教学数据大屏</UiLabel><span className="mt-1 block text-xs font-normal text-muted-foreground md:text-sm"><UiLabel>查看课程掌握度、签到趋势和待批改任务</UiLabel></span></span>
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-card/80 text-primary"><ArrowUpRight size={19}/></span>
        </Link>
      </div>
      <Breakdown title={uiText("有效题型分布")} icon="bank" counts={stats.typeCount} names={QUESTION_TYPE_LABELS}/>
    </div>
    <Usage/>
  </PageFrame>;
}
