'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { Dialog, DialogContent, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Table, TableRow, TableHeader, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { AsyncState } from '@/components/ui/async-state';
import { PageFrame, MetricStrip, Toolbar, SearchField, ChoiceField } from '@/components/ui/workspace';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { SetActiveNav } from '@/components/app-shell';
import { formatDateTime, formatRelative } from '@/lib/date';
import { BackButton } from '@/components/ui/back-button';
import { CaptureHistory } from '@/features/exams/capture-history';
import { RefreshCw, Timer, BellRing } from 'lucide-react';

interface MonitorStudent {
  student: { id: number; real_name: string; username: string; class_name: string };
  enroll_status: string;
  allow: boolean;
  state: 'pending' | 'active' | 'expired' | 'paused' | 'submitted' | 'absent';
  attempt: {
    id: number; started_at: string; deadline: string; submitted_at: string | null;
    status: string; risk_score: number; risk_flags: unknown; switch_count: number;
    fullscreen_exit_count: number; face_verified: boolean; face_strategy: string | null;
    submitted_via: string | null; device_fp: string | null;
  } | null;
  last_heartbeat_at: string | null;
  heartbeat_gap_seconds:number | null;
  reentry_count:number;
  events: Array<{ id: number; type: string; severity: string; detail: {gap_seconds?:number}|null; created_at: string }>;
  recent_event: { type: string; severity: string; created_at: string } | null;
}
interface MonitorPayload {
  exam: { id: number; title: string; status: string; start_at: string; end_at: string | null; config: {capture_enabled?:boolean;require_face?:boolean}|null };
  rows: MonitorStudent[];
}

const STATE_META: Record<string, { label: string; cls: string }> = {
  active: { label: '进行中', cls: 'bg-teal-100 text-teal-700' },
  expired: { label: '超时', cls: 'bg-red-100 text-red-600' },
  submitted: { label: '已交卷', cls: 'bg-indigo-100 text-indigo-700' },
  pending: { label: '未开始', cls: 'bg-slate-100 text-muted-foreground' },
  paused: { label: '暂停', cls: 'bg-amber-100 text-amber-700' },
  absent: { label: '缺考', cls: 'bg-amber-50 text-amber-600' },
};

const EVENT_LABELS: Record<string, string> = {
  entry:'进入考试',reentry:'重新入场',heartbeat_restored:'心跳恢复',
  capture_started:'开始共享',capture_stopped:'停止共享',capture_denied:'未获授权',capture_mismatch:'共享范围不符',
  capture_failed:'截图失败',overlay:'页面遮挡',script_blocked:'脚本拦截',
  switch_away: '切屏', fullscreen_exit: '退全屏', fullscreen_revoke: '取消全屏', devtools: '开发者工具',
  copy: '复制', paste: '粘贴', blur: '失焦', face_absent: '人脸离席', multi_face: '多人脸',
  device_change: '换设备', zoom: '缩放', resize: '窗口缩放',
};

function riskOf(row: MonitorStudent): number {
  return row.attempt?.risk_score ?? 0;
}
function isAbnormal(row: MonitorStudent): boolean {
  if (riskOf(row) >= 60) return true;
  return row.recent_event?.severity === 'red' || row.recent_event?.severity === 'critical';
}

export default function ExamMonitorPage() {
  const uiText=useUiText();
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const [exam, setExam] = useState<MonitorPayload['exam'] | null>(null);
  const [rows, setRows] = useState<MonitorStudent[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [acting, setActing] = useState(false);
  const [extendVal, setExtendVal] = useState('5');

  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('all');
  const [failure,setFailure]=useState('');
  const [ending,setEnding]=useState(false);
  const latest=useRef(0);
  const applyRows = useCallback((next: MonitorStudent[]) => {
    setRows(next);
    // 清理已不存在的选中项
    setSelected((prev) => {
      const ids = new Set(next.filter(r=>r.state==='active').map((r) => r.student.id));
      return new Set([...prev].filter((x) => ids.has(x)));
    });
  }, []);

  const load = useCallback(async () => {
    const request=++latest.current;
    try {
      const res = await apiFetch(`/api/teacher/exams/${id}/monitor`);
      if (request!==latest.current)return;
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setFailure(j.error||'加载失败');
        return;
      }
      const j: MonitorPayload = await res.json();
      setFailure('');
      if(request!==latest.current)return;
      setExam(j.exam);
      applyRows(j.rows);
    } catch {
      if(request===latest.current)setFailure('监考数据刷新失败');
    } finally {
      if(request===latest.current)setLoading(false);
    }
  }, [id, applyRows]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]);

  const stats = useMemo(() => {
    const total = rows.length;
    const active = rows.filter((r) => r.state === 'active').length;
    const submitted = rows.filter((r) => r.state === 'submitted').length;
    const abnormal = rows.filter(isAbnormal).length;
    return { total, active, submitted, abnormal };
  },[rows]);
  const visible=rows.filter(r=>(filter==='all'||(filter==='risk'?isAbnormal(r):r.state===filter))&&
    [r.student.real_name,r.student.username,r.student.class_name].join(' ').includes(query.trim()));
  const active=visible.filter(r=>r.state==='active');
  const allSelected=!!active.length && active.every(r=>selected.has(r.student.id));

  const toggleAll = (checked: boolean) => {
    if (checked) setSelected(new Set(active.map((r) => r.student.id)));
    else setSelected(new Set());
  };
  const toggleOne = (sid: number, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(sid); else next.delete(sid);
      return next;
    });
  };

  const doAction = async (action: 'terminate' | 'extend' | 'remind', extraMinutes?: number) => {
    if (selected.size === 0) { toast.error(localMessage('请先选择考生')); return; }
    setActing(true);
    try {
      const body: Record<string, unknown> = { action, student_ids: [...selected] };
      if (action === 'extend') body.extra_minutes = extraMinutes;
      const res = await apiFetch(`/api/teacher/exams/${id}/monitor`, { method: 'POST', body: JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok) { toast.error(localMessage(j.error || '操作失败')); return; }
      if (action === 'terminate') toast.success(localMessage(`已结束 ${selected.size} 名考生的考试`));
      else if (action === 'extend') toast.success(localMessage(`已为 ${selected.size} 名考生延长 ${extraMinutes} 分钟`));
      else toast.success(localMessage(`已向 ${selected.size} 名考生发送提醒`));
      setSelected(new Set());
      void load();
    } catch { toast.error(localMessage('网络异常')); } finally {setActing(false);setEnding(false);}

  };

  return (
    <PageFrame>
      <SetActiveNav href="/teacher/exams" />
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-3">
        <BackButton to="/teacher/exams" />
        <h1 className="text-lg font-semibold text-foreground"><UiLabel>实时监考台</UiLabel></h1>
        <Badge className="bg-accent text-primary whitespace-normal break-all">{exam?.title || '…'}</Badge>
        {exam?.status === 'active' && <Badge className="bg-teal-100 text-teal-700 animate-pulse"><UiLabel>考试进行中</UiLabel></Badge>}
        <div className="flex-1" />
        <Button variant="outline" onClick={load} className="cursor-pointer"><RefreshCw className="w-4 h-4" /><UiLabel>刷新</UiLabel></Button>
        <Button variant="outline" onClick={() => router.push(`/teacher/exams/${id}`)} className="cursor-pointer"><UiLabel>考试详情</UiLabel></Button>
      </div>

      {/* 统计数据卡 */}
      <MetricStrip items={[
        {label:'报考人数',value:stats.total},{label:'作答中',value:stats.active},
        {label:'已交卷',value:stats.submitted},{label:'异常',value:stats.abnormal},
      ]}/>
      <Toolbar>
        <SearchField className="w-full sm:w-44" placeholder={uiText("搜索考生或班级")} value={query} onChange={e=>{setQuery(e.target.value);setSelected(new Set());}}/>
        <ChoiceField label={uiText("监考状态")} className="w-32" value={filter} onChange={value=>{setFilter(value);setSelected(new Set());}}
          options={[{value:'all',label:'全部状态'},{value:'risk',label:'异常'},...Object.entries(STATE_META).map(([value,m])=>({value,label:m.label}))]}/>
          <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
            <Checkbox checked={allSelected} onCheckedChange={(v: boolean) => toggleAll(!!v)} />
            <UiLabel>全选作答中</UiLabel>
          </label>
          <span className="text-sm text-muted-foreground"><UiLabel>已选</UiLabel> <b className="text-primary">{selected.size}</b> <UiLabel>人</UiLabel></span>
          <div className="flex-1" />
          <Button variant="destructive" disabled={selected.size === 0 || acting} onClick={()=>setEnding(true)} className="cursor-pointer">
            <Timer className="w-4 h-4" /><UiLabel>结束考试交卷</UiLabel>
          </Button>
          <div className="flex items-center gap-1">
            <Input type="number" min={1} value={extendVal} onChange={(e) => setExtendVal(e.target.value)} aria-label={uiText("延长分钟数")} className="w-20 text-center" />
            <Button variant="outline" disabled={selected.size === 0 || acting} onClick={() => doAction('extend', Number(extendVal))} className="cursor-pointer"><UiLabel>延长分钟</UiLabel></Button>
          </div>
          <Button variant="secondary" disabled={selected.size === 0 || acting} onClick={() => doAction('remind')} className="cursor-pointer">
            <BellRing className="w-4 h-4" /><UiLabel>站内提醒</UiLabel>
          </Button>
      </Toolbar>
      {failure?<AsyncState state="error" error={failure} onRetry={load}/>:loading?<AsyncState state="loading"/>:
        !visible.length?<AsyncState state="empty" emptyTitle="暂无匹配考生"/>:
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table stackOnMobile>
            <TableHeader><TableRow>
              {['考生 / 班级','状态','个人截止','风险分','切屏 / 退全屏','最近事件'].map(label=><TableHead key={label}><UiLabel>{label}</UiLabel></TableHead>)}
            </TableRow></TableHeader>
            <TableBody>{visible.map(r=><TableRow key={r.student.id} className="max-md:grid-cols-2">
              <TableCell><label className="flex items-center gap-3">
                <Checkbox aria-label={uiText('选择'+r.student.real_name)} checked={selected.has(r.student.id)} disabled={r.state!=='active'||acting}
                  onCheckedChange={v=>toggleOne(r.student.id,!!v)}/>
                <span>{r.student.real_name}<span className="block text-xs text-muted-foreground">{r.student.class_name}</span></span>
              </label></TableCell>
              <TableCell className="max-md:text-right">{STATE_META[r.state]?.label??r.state}
                {r.attempt?.face_strategy === 'skipped' ?
                  <span className="block text-xs font-medium text-amber-700"><UiLabel>已跳过摄像头</UiLabel></span> :
                  r.attempt && (exam?.config?.require_face ?? !exam?.config) &&
                  <span className="block text-xs text-muted-foreground"><UiLabel>{r.attempt.face_verified?'浏览器报告单人入镜，未核实身份':'待完成单人检测'}</UiLabel></span>}
              </TableCell>
              <TableCell className="whitespace-nowrap">{r.attempt?formatDateTime(r.attempt.deadline):'—'}
                {r.last_heartbeat_at && <p className="text-xs text-muted-foreground">
                  <UiLabel>最后心跳</UiLabel> {new Date(r.last_heartbeat_at).toLocaleTimeString('zh-CN',{hour12:false})}
                </p>}
                {r.heartbeat_gap_seconds != null && <p className="text-xs font-medium text-amber-700">
                  <UiLabel>心跳中断</UiLabel> {r.heartbeat_gap_seconds} <UiLabel>秒</UiLabel>
                </p>}
                {r.reentry_count>0 && <p className="text-xs text-muted-foreground"><UiLabel>重新入场</UiLabel> × {r.reentry_count}</p>}
                {r.attempt?.submitted_at&&<p className="text-xs text-muted-foreground"><UiLabel>交卷</UiLabel> {formatDateTime(r.attempt.submitted_at)}</p>}
              </TableCell>
              <TableCell className="max-md:text-right"><span className="md:hidden"><UiLabel>风险分</UiLabel> </span>{r.attempt?riskOf(r):'—'}</TableCell>
              <TableCell><span className="md:hidden"><UiLabel>切屏 / 退全屏</UiLabel> </span>{r.attempt?(r.attempt.switch_count??0)+' / '+(r.attempt.fullscreen_exit_count??0):'—'}</TableCell>
              <TableCell>
                {exam?.config?.capture_enabled && r.attempt &&
                  <CaptureHistory examId={exam.id} attemptId={r.attempt.id} name={r.student.real_name}/>}
                {!r.events.length?'—':<details>
                <summary className="cursor-pointer text-primary">{r.events.length} <UiLabel>条记录</UiLabel></summary>
                {r.events.slice().reverse().map(ev=><p className="py-1 text-xs" key={ev.id}>
                  <UiLabel>{EVENT_LABELS[ev.type]??ev.type}</UiLabel> · <UiLabel>{formatRelative(ev.created_at)}</UiLabel>
                  {typeof ev.detail?.gap_seconds==='number' && <> · <UiLabel>心跳间隔</UiLabel> {ev.detail.gap_seconds} <UiLabel>秒</UiLabel></>}
                </p>)}
              </details>}</TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </div>}
      <Dialog open={ending} onOpenChange={setEnding}>
        <DialogContent><DialogTitle><UiLabel>结束所选考生的考试</UiLabel></DialogTitle>
          <p className="text-sm"><UiLabel>将按最后保存的作答提交</UiLabel> {selected.size} <UiLabel>份答卷，考生无法继续修改。</UiLabel></p>
          <DialogFooter>
            <Button variant="outline" onClick={()=>setEnding(false)}><UiLabel>取消</UiLabel></Button>
            <Button variant="destructive" disabled={acting} onClick={()=>void doAction('terminate')}><UiLabel>确认结束</UiLabel></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageFrame>
  );
}
