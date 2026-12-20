'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { AsyncState } from '@/components/ui/async-state';
import { PageFrame } from '@/components/ui/workspace';
import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { SetActiveNav } from '@/components/app-shell';
import { questionTypeLabel } from '@/lib/labels';
import { BackButton } from '@/components/ui/back-button';
import { ReviewContent } from '@/features/exams/review-content';
import { RefreshCw, Send, CheckCircle2, ClipboardList, Sparkles, Wand2 } from 'lucide-react';
import { cn } from '@/lib/utils';

function parseOptions(raw: unknown): Array<{ key: string; text: string }> {
  if (Array.isArray(raw)) {
    return raw.map((o: any) => ({ key: String(o?.key ?? ''), text: String(o?.text ?? o ?? '') }));
  }
  if (typeof raw === 'string' && raw) {
    const flat = raw.split('\n').map((s) => s.trim()).filter(Boolean);
    return flat.length ? flat.map((t, i) => ({ key: String.fromCharCode(65 + i), text: t })) : [];
  }
  return [];
}

interface GradingRow {
  grading_id: number; student_id: number; student_name: string; student_answer: string;
  full_score: number; status: string;
  ai_total_score: number | null; ai_overall_comment: string | null;
  ai_dimension_scores: Record<string, number> | null; ai_annotations: Array<{ content?: string; comment?: string; type?: string; point_deduction?: number }> | null;
  ai_unmastered_ids: number[] | null; ai_generated_probability: number | null;
}
interface GradingGroup {
  question_id: number; question_type: string; content: string; answer: string;
  analysis?: string; options?: unknown;
  rows: GradingRow[];
}
interface GradingPayload {
  exam: { id: number; title: string };
  pending_count: number;
  queued_count: number;
  grouped: GradingGroup[];
}

export default function ExamGradingPage() {
  const uiText=useUiText();
  const { id } = useParams() as { id: string };
  const [exam, setExam] = useState<{ id: number; title: string } | null>(null);
  const [groups, setGroups] = useState<GradingGroup[]>([]);
  const [queued, setQueued] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [activeIdx, setActiveIdx] = useState(0);
  const [loadError,setLoadError]=useState('');
  const [loading, setLoading] = useState(true);
  const [scores, setScores] = useState<Record<number, string>>({});
  const [comments, setComments] = useState<Record<number, string>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [aiBatchLoading, setAiBatchLoading] = useState(false);

  const aiBatch = async () => {
    if (!pendingCount) { toast.info(localMessage('当前已无待批题目')); return; }
    setAiBatchLoading(true);
    try {
      const res = await apiFetch(`/api/teacher/exams/${id}/grading`, { method: 'POST', body: JSON.stringify({ action: 'ai_batch' }) });
      const j = await res.json();
      if (!res.ok) { toast.error(localMessage(j.error || 'AI 批量批改失败')); return; }
      toast.success(localMessage(`AI 批量批改完成：成功 ${j.done ?? 0} 条，失败 ${j.fail ?? 0} 条`));
      load(true);
    } catch { toast.error(localMessage('网络异常')); } finally {setAiBatchLoading(false);}
  };

  const load = useCallback(async (silent = false) => {
    try {
      const res = await apiFetch(`/api/teacher/exams/${id}/grading`);
      const j = await res.json();
      if (!res.ok) {setLoadError(j.error||'加载失败');return;}
      setLoadError('');
      const payload: GradingPayload = j;
      setExam(payload.exam);
      setGroups(payload.grouped);
      setPendingCount(payload.pending_count);
      setQueued(payload.queued_count);
      setActiveIdx((prev) => Math.min(prev, Math.max(0, payload.grouped.length - 1)));
      // 预填 AI 初评：分数与评语（若教师尚未手动填），便于直接采纳或微调
      setScores((prev) => {
        const next = { ...prev };
        for (const gr of payload.grouped) for (const g of gr.rows) {
          if (next[g.grading_id] === undefined && g.ai_total_score != null) next[g.grading_id] = String(g.ai_total_score);
        }
        return next;
      });
      setComments((prev) => {
        const next = { ...prev };
        for (const gr of payload.grouped) for (const g of gr.rows) {
          if (next[g.grading_id] === undefined && g.ai_overall_comment) next[g.grading_id] = g.ai_overall_comment;
        }
        return next;
      });
    } catch {setLoadError('网络异常');} finally {setLoading(false);}
  }, [id]);

  useEffect(() => { load(); }, [load]);

  useEffect(()=>{
    if (!queued) return;
    const timer = setInterval(()=>void load(true),3000);
    return ()=>clearInterval(timer);
  },[queued,load]);

  const active = groups[activeIdx] || null;

  const saveRow = async (g: GradingRow) => {
    const val = Number(scores[g.grading_id]);
    if (!scores[g.grading_id]?.trim()|| Number.isNaN(val)) { toast.error(localMessage('请输入分数')); return; }
    if (val < 0 || val > g.full_score) { toast.error(localMessage(`分数需在 0 ~ ${g.full_score} 之间`)); return; }
    setSavingId(g.grading_id);
    try {
      const res = await apiFetch(`/api/teacher/exams/${id}/grading`, {
        method: 'POST',
        body: JSON.stringify({ items: [{ grading_id: g.grading_id, score: val, comment: comments[g.grading_id]?.trim() }] }),
      });
      const j = await res.json();
      if (!res.ok) { toast.error(localMessage(j.error || '保存失败')); return; }
      toast.success(localMessage('已批改该条'));
      load(true);
    } catch { toast.error(localMessage('网络异常')); } finally {setSavingId(null);}
  };

  const adoptAI = (g: GradingRow) => {
    if (g.ai_total_score == null) { toast.info(localMessage('该条暂无 AI 建议分')); return; }
    setScores((p) => ({ ...p, [g.grading_id]: String(g.ai_total_score) }));
    if (g.ai_overall_comment) {
      const c: string = g.ai_overall_comment;
      setComments((p) => ({ ...p, [g.grading_id]: c }));
    }
    toast.success(localMessage(`已采用 AI 建议分 ${g.ai_total_score}`));
  };

  const saveAll = async () => {
    if (!active) return;
    const items: Array<{ grading_id: number; score: number; comment?: string }> = [];
    for (const g of active.rows) {
      const val = Number(scores[g.grading_id]);
      if (!scores[g.grading_id]?.trim()||Number.isNaN(val)) { toast.error(localMessage(`「${g.student_name}」未填分数`)); return; }
      if (val < 0 || val > g.full_score) { toast.error(localMessage(`「${g.student_name}」分数需在 0 ~ ${g.full_score} 之间`)); return; }
      items.push({ grading_id: g.grading_id, score: val, comment: comments[g.grading_id]?.trim() });
    }
    setSavingAll(true);
    try {
      const res = await apiFetch(`/api/teacher/exams/${id}/grading`, { method: 'POST', body: JSON.stringify({ items }) });
      const j = await res.json();
      if (!res.ok) { toast.error(localMessage(j.error || '保存失败')); return; }
      toast.success(localMessage(`已保存 ${items.length} 条`));
      load(true);
    } catch { toast.error(localMessage('网络异常')); } finally {setSavingAll(false);}
  };

  return (
    <PageFrame>
      <SetActiveNav href="/teacher/exams" />
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-3">
        <BackButton to="/teacher/exams" />
        <h1 className="text-lg font-semibold text-foreground"><UiLabel>考试复核</UiLabel></h1>
        <Badge className="bg-accent text-primary whitespace-normal break-all">{exam?.title || '…'}</Badge>
        <Badge className={pendingCount > 0 ? 'bg-rose-100 text-rose-600' : 'bg-emerald-100 text-emerald-700'}>
          <UiLabel>{queued > 0 && '自动批改中 '+queued+' 题 · '}</UiLabel>
          <UiLabel>{pendingCount > 0 ? `待批 ${pendingCount} 题` : queued ? '等待复核' : '已全部批完'}</UiLabel>
        </Badge>
        <div className="flex-1" />
        <Button variant="outline" onClick={aiBatch} disabled={aiBatchLoading || pendingCount === 0} className="cursor-pointer">
          <Sparkles className={cn('w-4 h-4', aiBatchLoading && 'animate-pulse')} /><UiLabel>{aiBatchLoading ? 'AI 批量批改中…' : 'AI 批量批改'}</UiLabel>
        </Button>
        <Button variant="outline" onClick={() => { setRefreshing(true); void load(true).finally(()=>setRefreshing(false)); }} className="cursor-pointer">
          <RefreshCw className={cn('w-4 h-4', refreshing && 'animate-spin')} /><UiLabel>刷新</UiLabel>
        </Button>
      </div>

      {loadError?<AsyncState state="error" error={loadError} onRetry={()=>void load()}/>:loading ? (
        <div className="animate-pulse h-64 bg-slate-100 rounded-xl" />
      ) : queued > 0 && !pendingCount ? (
        <Card className="p-8 text-center" role="status"><UiLabel>正在后台批改，结果会自动更新。可以离开此页。</UiLabel></Card>
      ) : pendingCount === 0 ? (
        <Card className="border-border shadow-none">
          <div className="p-10 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
            <p className="font-semibold text-foreground"><UiLabel>当前答卷已复核完成</UiLabel></p>
            <p className="text-sm text-muted-foreground"><UiLabel>可前往成绩报表页公布成绩</UiLabel></p>
          </div>
        </Card>
      ) : (
        <div className="grid lg:grid-cols-[16rem_minmax(0,1fr)] gap-4">
          {/* 左栏：题目列表 */}
          <Card className="border-border shadow-none h-fit lg:sticky lg:top-4">
            <div className="p-4 flex items-center gap-2 border-b border-slate-100">
              <ClipboardList className="w-4 h-4 text-violet-400" />
              <span className="font-semibold text-sm text-foreground"><UiLabel>待批题目</UiLabel></span>
            </div>
            <div className="p-3 space-y-1.5 max-h-[70vh] overflow-y-auto">
              {groups.map((g, i) => (
                <button
                  key={g.question_id}
                  onClick={() => setActiveIdx(i)}
                  className={cn(
                    'w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer',
                    i === activeIdx ? 'border-primary bg-accent' : 'border-slate-100 bg-slate-50 hover:bg-accent/50'
                  )}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-sm font-medium text-foreground truncate"><UiLabel>待批项</UiLabel> {i + 1}</span>
                    <Badge className="bg-white text-primary border border-violet-200">{g.rows.length} <UiLabel>人</UiLabel></Badge>
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">{g.content}</p>
                </button>
              ))}
            </div>
          </Card>

          {/* 右栏：题干 + 学生作答 */}
          {active && (
            <Card className="border-border shadow-none">
              <div className="p-4 border-b border-slate-100 space-y-2">
                <div className="flex items-center gap-2">
                  <Badge className="bg-primary text-white"><UiLabel>{questionTypeLabel(active.question_type)}</UiLabel></Badge>
                  <span className="text-sm font-semibold text-foreground"><UiLabel>待批项</UiLabel> {activeIdx + 1}</span>
                  <div className="flex-1" />
                  <Button variant="outline" size="sm" onClick={saveAll} disabled={savingAll || active.rows.length === 0} className="cursor-pointer">
                    <Send className="w-4 h-4" /><UiLabel>{savingAll ? '保存中…' : '全部保存剩余'}</UiLabel>
                  </Button>
                </div>
                <p className="text-sm text-slate-600 whitespace-pre-wrap">{active.content}</p>
                {parseOptions(active.options).length > 0 && (
                  <div className="text-sm text-slate-600 flex flex-wrap gap-2">
                    {parseOptions(active.options).map((o) => (
                      <span key={o.key} className="bg-slate-100 rounded-md px-2 py-0.5 text-xs"><b>{o.key}.</b> {o.text}</span>
                    ))}
                  </div>
                )}
                {active.answer && (
                  <div className="text-xs text-emerald-700 bg-emerald-50 rounded-lg p-2.5"><b><UiLabel>参考答案：</UiLabel></b><ReviewContent type={active.question_type} value={active.answer} reference /></div>
                )}
                {active.analysis && (
                  <div className="text-xs text-muted-foreground bg-sky-50 rounded-lg p-2.5 whitespace-pre-wrap"><b><UiLabel>解析：</UiLabel></b>{active.analysis}</div>
                )}
              </div>
              <div className="p-4 space-y-4">
                {active.rows.map((g) => (
                  <div key={g.grading_id} className="border border-slate-100 rounded-xl p-4 space-y-3 bg-gradient-to-br from-white to-slate-50/50">
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="w-8 h-8 rounded-lg bg-primary text-white text-xs font-bold flex items-center justify-center">
                        {g.student_name[0] || '?'}
                      </div>
                      <span className="text-sm font-medium text-foreground">{g.student_name}</span>
                      <Badge className="bg-amber-50 text-amber-600 border border-amber-200"><UiLabel>待批</UiLabel></Badge>
                      {g.ai_total_score != null && (
                        <Badge className="bg-accent text-primary border border-violet-200">
                          <Sparkles className="w-3 h-3 mr-1" /><UiLabel>AI 建议</UiLabel> {g.ai_total_score} <UiLabel>分</UiLabel>
                        </Badge>
                      )}
                      <div className="flex-1" />
                      <span className="text-xs text-muted-foreground"><UiLabel>满分</UiLabel> {g.full_score} <UiLabel>分</UiLabel></span>
                    </div>
                    <div className="bg-white border border-slate-100 rounded-lg p-3 text-sm text-slate-600">
                      <div className="text-xs text-muted-foreground mb-1"><UiLabel>学生作答</UiLabel></div>
                      <ReviewContent type={active.question_type} value={g.student_answer} />
                    </div>

                    {g.ai_overall_comment && (
                      <div className="bg-accent/70 border border-violet-100 rounded-lg p-3 space-y-1.5">
                        <div className="text-xs font-medium text-primary flex items-center gap-1"><Sparkles className="w-3 h-3" /><UiLabel>AI 评语</UiLabel></div>
                        <p className="text-sm text-slate-600 whitespace-pre-wrap">{g.ai_overall_comment}</p>
                        {(g.ai_annotations || []).length > 0 && (
                          <ul className="text-xs text-muted-foreground space-y-1 pt-1 border-t border-violet-100/70">
                            {g.ai_annotations!.map((a, idx) => (
                              <li key={idx} className="[overflow-wrap:anywhere]">
                                {a.content && <span className="whitespace-pre-wrap font-medium">{a.content}</span>}
                                {a.comment && <span className="block">{a.comment}</span>}
                                {typeof a.point_deduction === 'number' && a.point_deduction > 0 &&
                                  <span className="text-amber-800"><UiLabel>建议扣分</UiLabel> {a.point_deduction}</span>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    <div className="grid sm:grid-cols-2 gap-3 items-end">
                      <div>
                        <label className="text-xs text-muted-foreground mb-1 block"><UiLabel>分数（0 ~</UiLabel> {g.full_score}）</label>
                        <Input
                          type="number"
                          min={0}
                          max={g.full_score}
                          step={0.5}
                          value={scores[g.grading_id] ?? ''}
                          placeholder={g.ai_total_score != null ? `AI: ${g.ai_total_score}` : `0 ~ ${g.full_score}`}
                          onChange={(e) => setScores((p) => ({ ...p, [g.grading_id]: e.target.value }))}
                          className="w-full"
                        />
                      </div>
                      <div className="flex gap-2 justify-start sm:justify-end">
                        <Button variant="outline" size="sm" onClick={() => adoptAI(g)} disabled={g.ai_total_score == null} className="cursor-pointer" title={uiText("采用 AI 建议分与评语")}>
                          <Wand2 className="w-4 h-4" /><UiLabel>采纳 AI 分</UiLabel>
                        </Button>
                        <Button
                          variant="default"
                          size="sm"
                          disabled={savingId === g.grading_id}
                          onClick={() => saveRow(g)}
                          className="bg-primary cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" /><UiLabel>{savingId === g.grading_id ? '保存中…' : '保存单条'}</UiLabel>
                        </Button>
                      </div>
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block"><UiLabel>批改评语（可选）</UiLabel></label>
                      <Textarea
                        value={comments[g.grading_id] ?? ''}
                        placeholder={uiText("填写批改评语…")}
                        onChange={(e) => setComments((p) => ({ ...p, [g.grading_id]: e.target.value }))}
                        className="min-h-16"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}
    </PageFrame>
  );
}
