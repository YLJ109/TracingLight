'use client';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { PageFrame } from '@/components/ui/workspace';
import { apiFetch } from '@/lib/api-fetch';
import { useState, useEffect, useCallback } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { AssignmentHeading } from '@/features/assignments/assignment-heading';
import { SetActiveNav } from '@/components/app-shell';
import {
  Users, MessageSquare, Send, Loader2, BookOpen, CheckCircle2, Eye,
} from 'lucide-react';
import { toast } from 'sonner';

interface PeerTarget {
  assignment_id: number;
  question_id: number;
  question_type: string;
  content: string;
  reference_answer: string | null;
  full_score: number;
  reviewee_id: number;
  peer_label: string;
  reviewee_name: string | null;
  student_answer: string | null;
}

interface PeerGroup {
  assignment: { id: number; title: string; course_name: string; total_score: number };
  config: { enabled: boolean; count: number; reveal_name: boolean };
  submitted: boolean;
  targets: PeerTarget[];
}

const DIMENSIONS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'knowledge_accuracy', label: '知识点准确性', hint: '是否扣准要点、概念正确' },
  { key: 'logic_completeness', label: '逻辑完整性', hint: '推理/步骤是否完整' },
  { key: 'expression_clarity', label: '表达条理性', hint: '表述是否清晰规范' },
  { key: 'expansion', label: '拓展加分', hint: '有无超出参考答案的深入理解' },
];

const typeLabels: Record<string, string> = {
  single_choice: '单选', multiple_choice: '多选', multi_choice: '多选', judgment: '判断',
  fill_blank: '填空', short_answer: '简答', essay: '论述', code: '编程', programming: '编程', attachment: '实验',
};

function fmt(n: number): string {
  return Number.isInteger(n) ? n.toString() : parseFloat(n.toFixed(2)).toString();
}

export default function StudentPeerReviewPage() {
  const uiText=useUiText();
  const [loadError,setLoadError] = useState(false);
  const [groups, setGroups] = useState<PeerGroup[]>([]);
  const [loading, setLoading] = useState(true);
  // 每份待评的分值/维度/评语（key = `${assignment_id}:${question_id}:${reviewee_id}`）
  const [scores, setScores] = useState<Record<string, string>>({});
  const [dims, setDims] = useState<Record<string, Record<string, number>>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/student/peer-review');
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error();
      setGroups(json.data || []);
      setLoadError(false);
    } catch { setLoadError(true); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const submitReview = async (t: PeerTarget) => {
    const key = `${t.assignment_id}:${t.question_id}:${t.reviewee_id}`;
    const scoreVal = Number(scores[key]);
    if (!scores[key]?.trim() || !Number.isFinite(scoreVal) || scoreVal < 0 || scoreVal > t.full_score) {
      toast.error(localMessage(`请为 ${t.peer_label} 提供一个 0~${fmt(t.full_score)} 的互评分`));
      return;
    }
    setSubmittingKey(key);
    try {
      const d = dims[key] || {};
      const res = await apiFetch('/api/student/peer-review', {
        method: 'POST',
        body: JSON.stringify({
          assignment_id: t.assignment_id,
          question_id: t.question_id,
          reviewee_id: t.reviewee_id,
          total_score: scoreVal,
          dimension_scores: (Object.keys(d).length ? {
            knowledge_accuracy: d.knowledge_accuracy ?? 0,
            logic_completeness: d.logic_completeness ?? 0,
            expression_clarity: d.expression_clarity ?? 0,
            expansion: d.expansion ?? 0,
          } : undefined),
          comment: comments[key] || '',
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(localMessage(`已提交对 ${t.peer_label} 的互评`));
        await fetchData(); // 重新拉取（已评的待办消失）
      } else {
        toast.error(localMessage(json.error || '提交失败'));
      }
    } catch {
      toast.error(localMessage('网络错误'));
    } finally {
      setSubmittingKey(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> <UiLabel>加载中...</UiLabel>
      </div>
    );
  }

  const pendingGroups = groups.filter((g) => g.targets.length > 0);

  return (
    <PageFrame>
      {/* 归属「我的作业」高亮 */}
      <SetActiveNav href="/student/assignments" />
      <AssignmentHeading title={uiText("生生互评")} description={uiText("对照参考要点，写出同学做得好的地方和具体改进建议。互评分仅供参考。")}/>
      {loadError ? <Card className="items-center py-10"><p role="alert"><UiLabel>互评任务加载失败</UiLabel></p><Button onClick={fetchData}><UiLabel>重试</UiLabel></Button></Card> : pendingGroups.length === 0 ? (
        <Card className="py-0">
          <CardContent className="p-12 text-center">
            <MessageSquare className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <p className="text-slate-500"><UiLabel>当前没有待互评的作业</UiLabel></p>
            <p className="text-sm text-muted-foreground mt-1"><UiLabel>当老师开启互评且你提交作业后，这里会出现同学的作答供你评价</UiLabel></p>
          </CardContent>
        </Card>
      ) : (
        pendingGroups.map((grp) => (
          <div key={grp.assignment.id} className="space-y-3">
            <div className="flex items-center gap-2 pt-2">
              <h2 className="font-semibold text-slate-800">{grp.assignment.title}</h2>
              <Badge variant="secondary" className="text-xs gap-1">
                <BookOpen className="w-3 h-3" /> {grp.assignment.course_name}
              </Badge>
              <Badge className="text-xs bg-teal-50 text-teal-700 border-teal-200">
                <Users className="w-3 h-3 mr-1" /> {grp.targets.length} <UiLabel>项待评 ·</UiLabel> <UiLabel>{grp.config.reveal_name ? "显示姓名" : "匿名互评"}</UiLabel>
              </Badge>
            </div>

            {grp.targets.map((t) => {
              const key = `${t.assignment_id}:${t.question_id}:${t.reviewee_id}`;
              return (
                <Card key={`${t.question_id}:${t.reviewee_id}`} className="py-0">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="w-8 h-8 rounded-lg bg-primary text-white text-sm font-bold flex items-center justify-center shrink-0">
                            {grp.targets.indexOf(t) + 1}
                          </span>
                          <span className="font-semibold text-teal-700">{t.peer_label}</span>
                          <Badge variant="outline" className="text-xs"><UiLabel>{typeLabels[t.question_type] || '其他'}</UiLabel></Badge>
                          <span className="text-xs text-muted-foreground"><UiLabel>满分</UiLabel> {fmt(t.full_score)}</span>
                          {t.reviewee_name && <Badge className="text-xs bg-primary/5 text-primary">{t.reviewee_name}</Badge>}
                        </div>
                        <p className="text-sm text-slate-700 mt-2 whitespace-pre-wrap">{t.content}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
                      <div className="rounded-lg border border-border bg-muted/50 p-3">
                        <p className="text-xs text-green-700 font-medium mb-1"><UiLabel>参考要点</UiLabel></p>
                        <p className="text-sm text-foreground whitespace-pre-wrap">{t.reference_answer || '—'}</p>
                      </div>
                      <div className="rounded-lg border border-border p-3">
                        <p className="text-xs text-primary font-medium mb-1">{t.peer_label} <UiLabel>的作答</UiLabel></p>
                        <p className="text-sm text-slate-700 whitespace-pre-wrap">{t.student_answer || <UiLabel>（未作答）</UiLabel>}</p>
                      </div>
                    </div>

                    {/* 评分输入 */}
                    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <span className="text-sm text-slate-500"><UiLabel>互评分</UiLabel></span>
                      <Input
                        type="number" aria-label={uiText("互评分")}
                        className="w-20 h-9 text-center"
                        min={0}
                        max={t.full_score}
                        step="any"
                        placeholder="0"
                        value={scores[key] || ''}
                        onChange={(e) => setScores((p) => ({ ...p, [key]: e.target.value }))}
                      />
                      <span className="text-xs text-muted-foreground">/ {fmt(t.full_score)}</span>
                    </div>

                    {/* 维度滑块（可选） */}
                    {(() => {
                      const d = dims[key] || {};
                      return (
                        <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 rounded-lg border border-slate-200 p-3">
                          <p className="text-xs text-muted-foreground md:col-span-2"><UiLabel>四维度量化（0~100，可选，用于汇总互评画像）</UiLabel></p>
                          {DIMENSIONS.map((dm) => (
                            <label key={dm.key} className="flex items-center gap-2 text-sm" title={uiText(dm.hint)}>
                              <span className="w-24 text-slate-600 shrink-0"><UiLabel>{dm.label}</UiLabel></span>
                              <input
                                type="range" min={0} max={100} value={d[dm.key] ?? 0}
                                onChange={(e) => setDims((p) => ({ ...p, [key]: { ...(p[key] || {}), [dm.key]: Number(e.target.value) } }))}
                                className="flex-1 accent-teal-600"
                              />
                              <span className="w-8 text-right text-xs text-slate-500 font-mono">{d[dm.key] ?? 0}</span>
                            </label>
                          ))}
                        </div>
                      );
                    })()}

                    <div className="mt-2">
                      <Textarea
                        rows={2}
                        placeholder="写下你的评价与建议（可选）：哪点做得好、哪些可改进..."
                        value={comments[key] || ''}
                        onChange={(e) => setComments((p) => ({ ...p, [key]: e.target.value }))}
                      />
                    </div>

                    <div className="mt-3 flex justify-end">
                      <Button
                        size="sm"
                        className="bg-teal-600 hover:bg-teal-700 gap-1"
                        disabled={!!submittingKey}
                        onClick={() => submitReview(t)}
                      >
                        {submittingKey === key ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        <UiLabel>提交互评</UiLabel>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ))
      )}
    </PageFrame>
  );
}