'use client';
import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-fetch';

import { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { SearchField, MetricStrip } from '@/components/ui/workspace';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ArrowLeft, ShieldAlert, Copy, ClipboardPaste, Minimize2, CheckCircle2, Loader2, AlertTriangle } from 'lucide-react';

import { AssignmentHeading } from '@/features/assignments/assignment-heading';

interface PasteRecord { questionId: number | null; preview: string; at: string }

interface MonitorRow {
  studentId: number;
  studentName: string;
  studentLevel: string;
  submitted: boolean;
  monitor: {
    copy_count: number;
    paste_count: number;
    blur_count: number;
    blur_seconds: number;
    time_spent_seconds: number;
    paste_records: PasteRecord[];
    suspicious_flag: boolean;
    suspicious_reason: string | null;
    snapshot: Record<string, unknown> | null;
  } | null;
}

interface MonitorData {
  assignment_title:string;
  assignment_id: number;
  monitor_config: Record<string, unknown>;
  rows: MonitorRow[];
  suspicious_count: number;
}

const levelLabels: Record<string, string> = { top: '全优层', medium: '勤奋中等层', weak: '提升层' };

function fmtDuration(sec: number): string {
  if (!sec || sec <= 0) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}时${m}分`;
  if (m > 0) return `${m}分${s}秒`;
  return `${s}秒`;
}

export default function TeacherAssignmentMonitorPage() {
  const uiText=useUiText();
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  const [data, setData] = useState<MonitorData | null>(null);
  const [loading, setLoading] = useState(true);
  const [search,setSearch] = useState('');
  const [flaggedOnly,setFlaggedOnly] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [config, setConfig] = useState<Record<string, unknown>>({});

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/api/teacher/assignments/${id}/monitor`);
      const json = await res.json();
      if (json.success) {
        setData(json.data);
        setConfig(json.data.monitor_config || {});
      }
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, [id]);

  useEffect(() => { fetchData(); }, [fetchData]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> <UiLabel>加载监控数据...</UiLabel>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-muted-foreground gap-4">
        <p><UiLabel>无法加载监控数据</UiLabel></p>
        <Button onClick={fetchData}><UiLabel>重试</UiLabel></Button>
        <Button variant="outline" onClick={()=>router.back()}><ArrowLeft/><UiLabel>返回</UiLabel></Button>
      </div>
    );
  }

  const rows = data.rows;
  const submittedRows = rows.filter(r => r.submitted);
  const monitoredRows = rows.filter(r => r.monitor);
  const suspiciousRows = rows.filter(r => r.monitor?.suspicious_flag);
  const avgBlur = monitoredRows.length ? Math.round(monitoredRows.reduce((s, r) => s + (r.monitor?.blur_count || 0), 0) / monitoredRows.length) : 0;

  const statCards = [
    {label:'学生总数',value:rows.length},
    {label:'已提交',value:submittedRows.length},
    {label:'有行为记录',value:monitoredRows.length},
    {label:'待复核',value:suspiciousRows.length},
  ];
  const visibleRows = rows.filter(row=>row.studentName?.includes(search.trim()) && (!flaggedOnly || row.monitor?.suspicious_flag));

  const cfgEnabled = (k: string) => !!config[k];
  const minTime = Number(config.min_time_seconds) || 0;
  const maxBlur = Number(config.max_blur_count) || null;
  const simThreshold = config.similarity_threshold == null ? null : Number(config.similarity_threshold);
  return (
    <div className="space-y-4">
      <AssignmentHeading assignment={data.assignment_title} title={uiText("作业行为监控")} description={uiText("异常标记仅供复核，请结合答卷和作答记录判断。")}/>
      <MetricStrip items={statCards}/>
      <details className="rounded-xl border bg-card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium"><UiLabel>查看本次作业的监督配置</UiLabel></summary>
        <div className="pt-3">
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge variant="outline" className={cfgEnabled('disable_copy') ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-400 border-slate-200'}>
              <UiLabel>禁用复制：</UiLabel><UiLabel>{cfgEnabled('disable_copy') ? '开启' : '未开启'}</UiLabel>
            </Badge>
            <Badge variant="outline" className={cfgEnabled('disable_paste') ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-400 border-slate-200'}>
              <UiLabel>禁用粘贴：</UiLabel><UiLabel>{cfgEnabled('disable_paste') ? '开启' : '未开启'}</UiLabel>
            </Badge>
            <Badge variant="outline" className={cfgEnabled('enable_fullscreen') ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-400 border-slate-200'}>
              <UiLabel>强制全屏：</UiLabel><UiLabel>{cfgEnabled('enable_fullscreen') ? '开启' : '未开启'}</UiLabel>
            </Badge>
            <Badge variant="outline" className="bg-slate-50 text-slate-500 border-slate-200">
              <UiLabel>最短用时：</UiLabel><UiLabel>{minTime > 0 ? fmtDuration(minTime) : '未设置'}</UiLabel>
            </Badge>
            {maxBlur != null && (
              <Badge variant="outline" className="bg-slate-50 text-slate-500 border-slate-200">
                <UiLabel>切屏阈值：</UiLabel>{maxBlur} <UiLabel>次</UiLabel>
              </Badge>
            )}
            {simThreshold != null && (
              <Badge variant="outline" className="bg-slate-50 text-slate-500 border-slate-200">
                <UiLabel>查重阈值：</UiLabel>{(simThreshold * 100).toFixed(0)}%
              </Badge>
            )}
            <span className="text-slate-400 self-center"><UiLabel>平均切屏次数：</UiLabel>{avgBlur}</span>
          </div>
        </div>
      </details>
      <Card className="gap-0 py-0">
        <div className="flex flex-wrap items-center gap-4 border-b px-4 py-3">
          <SearchField placeholder={uiText("搜索学生姓名")} value={search} onChange={e=>setSearch(e.target.value)}/>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={flaggedOnly} onChange={e=>setFlaggedOnly(e.target.checked)}/><UiLabel>只看待复核</UiLabel>
          </label>
          <span className="ml-auto text-sm text-muted-foreground">{visibleRows.length} <UiLabel>名学生</UiLabel></span>
        </div>
        <CardContent className="p-0">
          <div>
            <Table className="w-full text-sm">
              <TableHeader>
                <TableRow className="border-b bg-slate-50/80 text-slate-500">
                  <TableHead className="text-left px-4 py-2.5 font-medium"><UiLabel>学生</UiLabel></TableHead>
                  <TableHead className="text-center px-3 py-2.5 font-medium"><UiLabel>提交</UiLabel></TableHead>
                  <TableHead className="text-center px-3 py-2.5 font-medium"><UiLabel>用时</UiLabel></TableHead>
                  <TableHead className="text-center px-3 py-2.5 font-medium"><span className="inline-flex items-center gap-1"><Copy className="w-3.5 h-3.5" /><UiLabel>复制</UiLabel></span></TableHead>
                  <TableHead className="text-center px-3 py-2.5 font-medium"><span className="inline-flex items-center gap-1"><ClipboardPaste className="w-3.5 h-3.5" /><UiLabel>粘贴</UiLabel></span></TableHead>
                  <TableHead className="text-center px-3 py-2.5 font-medium"><span className="inline-flex items-center gap-1"><Minimize2 className="w-3.5 h-3.5" /><UiLabel>切屏</UiLabel></span></TableHead>
                  <TableHead className="text-center px-3 py-2.5 font-medium"><UiLabel>复核提示</UiLabel></TableHead>
                  <TableHead className="text-center px-3 py-2.5 font-medium"><UiLabel>操作</UiLabel></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.length === 0 ? (
                  <TableRow><TableCell colSpan={8} className="text-center py-10 text-slate-400"><UiLabel>没有符合条件的学生</UiLabel></TableCell></TableRow>
                ) : visibleRows.map((r) => {
                  const m = r.monitor;
                  const isSuspicious = !!m?.suspicious_flag;
                  const sLimit = minTime > 0 ? !!(m && m.time_spent_seconds < minTime) : false;
                  const blurHigh = maxBlur != null ? !!(m && m.blur_count > maxBlur) : false;
                  const isExpandable = !!(m && m.paste_records && m.paste_records.length > 0);
                  return (
                    <FragmentRow
                      key={r.studentId}
                      row={r}
                      isExpanded={expanded === r.studentId}
                      onToggle={() => setExpanded(expanded === r.studentId ? null : r.studentId)}
                      isSuspicious={isSuspicious}
                      sLimit={sLimit}
                      blurHigh={blurHigh}
                      isExpandable={isExpandable}
                    />
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Footer note */}
          <div className="p-3 border-t bg-slate-50/60 text-xs text-slate-400 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" />
            <span><UiLabel>提示：前端采集（复制/粘贴/切屏/用时）为辅助监督信号，学生可通过修改浏览器等方式规避，不代表学术不端定论。请结合作答内容与批改台「AI疑似率」综合判断。点击某行「明细」可追溯该生粘贴内容片段。</UiLabel></span>
          </div>
        </CardContent>
      </Card>
    </div>
  );

  function FragmentRow({ row, isExpanded, onToggle, isSuspicious, sLimit, blurHigh, isExpandable }: {
    row: MonitorRow; isExpanded: boolean; onToggle: () => void;
    isSuspicious: boolean; sLimit: boolean; blurHigh: boolean; isExpandable: boolean;
  }) {
    const m = row.monitor;
    return (
      <>
        <TableRow className={`border-b hover:bg-slate-50/60 transition ${isSuspicious ? 'bg-red-50/40' : ''}`}>
          <TableCell className="px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="font-medium text-slate-800">{row.studentName}</span>
              <Badge className="text-[10px] bg-slate-100 text-slate-500"><UiLabel>{levelLabels[row.studentLevel] || row.studentLevel}</UiLabel></Badge>
            </div>
          </TableCell>
          <TableCell className="text-center px-3 py-2.5">
            {row.submitted
              ? <span className="inline-flex items-center gap-1 text-teal-600 text-xs"><CheckCircle2 className="w-3.5 h-3.5" /><UiLabel>已交</UiLabel></span>
              : <span className="text-slate-300 text-xs"><UiLabel>未交</UiLabel></span>}
          </TableCell>
          <TableCell className="text-center px-3 py-2.5 text-slate-600 font-mono text-xs">{m ? fmtDuration(m.time_spent_seconds) : '—'}</TableCell>
          <TableCell className={`text-center px-3 py-2.5 font-mono text-xs ${sLimit ? 'text-amber-600 font-bold' : 'text-slate-500'}`}>{m ? m.copy_count : '—'}</TableCell>
          <TableCell className={`text-center px-3 py-2.5 font-mono text-xs ${(m && m.paste_count > 0) ? 'text-amber-600' : 'text-slate-500'}`}>{m ? m.paste_count : '—'}</TableCell>
          <TableCell className={`text-center px-3 py-2.5 font-mono text-xs ${blurHigh ? 'text-red-600 font-bold' : 'text-slate-500'}`}>
            <UiLabel>{m ? `${m.blur_count}次${m.blur_seconds > 0 ? `/${fmtDuration(m.blur_seconds)}` : ''}` : '—'}</UiLabel>
          </TableCell>
          <TableCell className="text-center px-3 py-2.5">
            {isSuspicious ? (
              <Badge className="bg-red-50 text-red-700 border-red-200" title={m?.suspicious_reason || ''}>
                <ShieldAlert className="w-3 h-3 mr-1" /><UiLabel>可疑</UiLabel>
              </Badge>
            ) : (
              <span className="text-muted-foreground text-xs"><UiLabel>{m ? "未标记" : "无记录"}</UiLabel></span>
            )}
          </TableCell>
          <TableCell className="text-center px-3 py-2.5">
            {isExpandable ? (
              <Button variant="ghost" size="sm" onClick={onToggle}><UiLabel>{isExpanded ? '收起' : '明细'}</UiLabel></Button>
            ) : (
              <span className="text-slate-300 text-xs">—</span>
            )}
          </TableCell>
        </TableRow>
        {isExpanded && isExpandable && (
          <TableRow className="border-b bg-slate-50/60">
            <TableCell colSpan={8} className="px-6 py-3">
              <p className="text-xs font-medium text-slate-500 mb-2 flex items-center gap-1"><ClipboardPaste className="w-3.5 h-3.5" /><UiLabel>粘贴内容追溯（最近</UiLabel> {m?.paste_records.length} <UiLabel>次）</UiLabel></p>
              <div className="space-y-1.5">
                {m!.paste_records.map((p, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs bg-white rounded-md border border-slate-200 p-2">
                    <Badge className="text-[10px] shrink-0 bg-slate-100 text-slate-500">{i + 1}</Badge>
                    <span className="text-slate-600 break-all flex-1"><UiLabel>{p.preview || '（空白粘贴）'}</UiLabel></span>
                    <span className="text-slate-300 shrink-0 font-mono text-[10px]">{p.at ? new Date(p.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''}</span>
                  </div>
                ))}
              </div>
            </TableCell>
          </TableRow>
        )}
      </>
    );
  }
}