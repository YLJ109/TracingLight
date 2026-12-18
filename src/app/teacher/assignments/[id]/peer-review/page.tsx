'use client';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-fetch';
import { formatDateTime } from '@/lib/date';
import { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ArrowLeft, Users, Loader2, MessageSquare, Eye } from 'lucide-react';
import { toast } from 'sonner';

import { AssignmentHeading } from '@/features/assignments/assignment-heading';

interface PeerReviewRow {
  id: number;
  question_id: number;
  question: { content: string; question_type: string } | null;
  reviewer_id: number;
  reviewer_name: string;
  reviewee_id: number;
  reviewee_name: string;
  total_score: number | null;
  dimension_scores: Record<string, number> | null;
  comment: string | null;
  status: string;
  created_at: string | null;
}

interface PeerScore { reviewee_id: number; reviewee_name: string; question_id: number; review_count: number; avg_score: number }

interface PeerData {
  assignment_title:string;
  config: { enabled: boolean; count: number; reveal_name: boolean };
  submissions: { submitted: number; total: number };
  reviews: PeerReviewRow[];
  peerScores: PeerScore[];
}

const typeLabels: Record<string, string> = {
  single_choice: '单选', multiple_choice: '多选', multi_choice: '多选', judgment: '判断',
  fill_blank: '填空', short_answer: '简答', essay: '论述', code: '编程', programming: '编程', attachment: '实验',
};

function fmt(n: number): string {
  return Number.isInteger(n) ? n.toString() : parseFloat(n.toFixed(2)).toString();
}

export default function TeacherPeerReviewPage() {
  const uiText=useUiText();
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  const [data, setData] = useState<PeerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<{ enabled: boolean; count: number; reveal_name: boolean }>({ enabled: false, count: 2, reveal_name: false });
  const [expandedReviewee, setExpandedReviewee] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/api/teacher/assignments/${id}/peer-review`);
      const json = await res.json();
      if (json.success) {
        setData(json.data);
        setConfig(json.data.config);
        setData(current=>current && {...current,config:json.data.config});
      } else {
        toast.error(localMessage(json.error || '加载失败'));
      }
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, [id]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const saveConfig = async (next: typeof config) => {
    setSaving(true);
    try {
      const res = await apiFetch(`/api/teacher/assignments/${id}/peer-review`, {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      const json = await res.json();
      if (json.success) {
        setConfig(json.data.config);
        setData(current=>current && {...current,config:json.data.config});
        toast.success(localMessage('互评配置已保存'));
      } else {
        toast.error(localMessage(json.error || '保存失败'));
      }
    } catch {
      toast.error(localMessage('网络错误'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> <UiLabel>加载互评数据...</UiLabel>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-muted-foreground gap-4">
        <p><UiLabel>无法加载互评数据</UiLabel></p>
        <Button variant="outline" onClick={()=>router.back()}><ArrowLeft/><UiLabel>返回</UiLabel></Button>
        <Button onClick={fetchData}><UiLabel>重试</UiLabel></Button>
      </div>
    );
  }

  const changed = config.enabled!==data.config.enabled || config.count!==data.config.count || config.reveal_name!==data.config.reveal_name;
  const groupedByReviewee = new Map<number, PeerReviewRow[]>();
  data.reviews.forEach((r) => {
    if (!groupedByReviewee.has(r.reviewee_id)) groupedByReviewee.set(r.reviewee_id, []);
    groupedByReviewee.get(r.reviewee_id)!.push(r);
  });

  return (
    <div className="space-y-4">
      <AssignmentHeading assignment={data.assignment_title} title={uiText("生生互评")} description={uiText("学生互评主观题，评分仅供参考。正式成绩由教师确认。")}/>
      {/* 配置 */}
      <Card>
        <CardContent>
          <fieldset disabled={saving} className="flex min-w-0 flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                className="accent-teal-600 w-4 h-4"
              />
              <UiLabel>开启互评</UiLabel>
            </label>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-500"><UiLabel>每人评阅</UiLabel></span>
              <Input
                type="number" aria-label={uiText("互评人数")} min={1} max={10} disabled={!config.enabled}
                value={config.count}
                onChange={(e) => {
                  const v = Math.max(1, Math.min(10, parseInt(e.target.value) || 1));
                  setConfig({ ...config, count: v });
                }}
                className="w-16 h-8 text-center"
              />
              <span className="text-slate-500"><UiLabel>位同学</UiLabel></span>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.reveal_name}
                onChange={(e) => setConfig({ ...config, reveal_name: e.target.checked })}
                className="accent-teal-600 w-4 h-4"
              />
              <Eye className="w-3.5 h-3.5 mr-0.5" /> <UiLabel>显示姓名</UiLabel>
            </label>
            <Button className="ml-auto" disabled={!changed} onClick={()=>saveConfig(config)}><UiLabel>{saving?'正在保存…':'保存配置'}</UiLabel></Button>
          </fieldset>
          <p className="mt-3 border-t pt-3 text-sm text-muted-foreground" role="status">
            <UiLabel>{data.config.enabled?'互评已开启':'互评已关闭'}</UiLabel> <UiLabel>· 已交</UiLabel> {data.submissions.submitted}/{data.submissions.total} <UiLabel>· 已收到</UiLabel> {data.reviews.length} <UiLabel>条互评</UiLabel>
            {changed && <span className="ml-3 text-amber-700"><UiLabel>更改尚未保存</UiLabel></span>}
          </p>
        </CardContent>
      </Card>

      {/* 互评分数总览（按被评人） */}
      {data.peerScores.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground"><UiLabel>互评分值总览（按被评人 × 题目）</UiLabel></CardTitle>
          </CardHeader>
          <CardContent>
            <div>
              <Table className="w-full text-sm">
                <TableHeader>
                  <TableRow className="text-left text-xs text-slate-400 border-b">
                    <TableHead className="py-1.5 pr-4"><UiLabel>被评同学</UiLabel></TableHead>
                    <TableHead className="py-1.5 pr-4"><UiLabel>总评</UiLabel></TableHead>
                    <TableHead className="py-1.5"><UiLabel>平均互评分</UiLabel></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(() => {
                    const byReviewee = new Map<number, PeerScore[]>();
                    data.peerScores.forEach((s) => {
                      if (!byReviewee.has(s.reviewee_id)) byReviewee.set(s.reviewee_id, []);
                      byReviewee.get(s.reviewee_id)!.push(s);
                    });
                    const rows = Array.from(byReviewee.entries()).sort((a, b) => b[1].length - a[1].length);
                    if (rows.length === 0) return <TableRow><TableCell className="py-3 text-slate-400"><UiLabel>暂无互评数据</UiLabel></TableCell></TableRow>;
                    return rows.map(([revieweeId, scores]) => {
                      const reviews = groupedByReviewee.get(revieweeId) || [];
                      const total = reviews.filter((r) => r.total_score != null);
                      const overall = total.length > 0
                        ? total.reduce((s, r) => s + (r.total_score || 0), 0) / total.length
                        : 0;
                      return (
                        <TableRow key={revieweeId} className="border-b border-slate-100">
                          <TableCell className="py-2 pr-4 font-medium text-slate-700">{scores[0].reviewee_name}</TableCell>
                          <TableCell className="py-2 pr-4 text-slate-500">{scores.length} <UiLabel>题被评 /</UiLabel> {total.length} <UiLabel>条评分</UiLabel></TableCell>
                          <TableCell className="py-2 font-mono font-bold text-teal-700">{fmt(Math.round(overall * 10) / 10)}</TableCell>
                        </TableRow>
                      );
                    });
                  })()}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 互评明细（按被评人分组） */}
      {data.reviews.length === 0 ? (
        <Card className="py-0">
          <CardContent className="p-12 text-center">
            <MessageSquare className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <p className="text-slate-500"><UiLabel>暂无互评记录</UiLabel></p>
            <p className="text-sm text-slate-400 mt-1"><UiLabel>开启互评且学生提交主观题后，这里会展示同学的匿名互评</UiLabel></p>
          </CardContent>
        </Card>
      ) : (
        Array.from(groupedByReviewee.entries()).map(([revieweeId, rows]) => (
          <Card key={revieweeId}>
            <CardHeader
              className="pb-2 cursor-pointer select-none"
              onClick={() => setExpandedReviewee(expandedReviewee === revieweeId ? null : revieweeId)}
            >
              <CardTitle className="text-sm flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-600" />
                <span className="text-slate-800">{rows[0].reviewee_name}</span>
                <Badge className="text-xs bg-teal-50 text-teal-700 border-teal-200">{rows.length} <UiLabel>条互评</UiLabel></Badge>
                <span className="ml-auto text-xs text-slate-400"><UiLabel>{expandedReviewee === revieweeId ? '收起 ▲' : '展开 ▼'}</UiLabel></span>
              </CardTitle>
            </CardHeader>
            {expandedReviewee === revieweeId && (
              <CardContent className="space-y-2">
                {rows.map((r) => (
                  <div key={r.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium text-indigo-700">{r.reviewer_name}</span>
                      <Badge variant="outline" className="text-xs"><UiLabel>{typeLabels[r.question?.question_type || ''] || '其他'}</UiLabel></Badge>
                      <span className="inline-flex items-center gap-1">
                        <Eye className="w-3.5 h-3.5 text-teal-600" />
                        <span className="font-mono font-bold text-teal-700">{r.total_score != null ? fmt(r.total_score) : '—'}</span>
                      </span>
                      {r.created_at && <span className="text-xs text-slate-400 ml-auto">{formatDateTime(r.created_at)}</span>}
                    </div>
                    {r.question && (
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">{r.question.content}</p>
                    )}
                    {r.dimension_scores && (
                      <div className="flex gap-2 mt-1 text-xs text-slate-500">
                        <span><UiLabel>知识:</UiLabel>{r.dimension_scores.knowledge_accuracy ?? 0}</span>
                        <span><UiLabel>逻辑:</UiLabel>{r.dimension_scores.logic_completeness ?? 0}</span>
                        <span><UiLabel>表达:</UiLabel>{r.dimension_scores.expression_clarity ?? 0}</span>
                        <span><UiLabel>拓展:</UiLabel>{r.dimension_scores.expansion ?? 0}</span>
                      </div>
                    )}
                    {r.comment && <p className="text-sm text-slate-600 mt-1 whitespace-pre-wrap">💬 {r.comment}</p>}
                  </div>
                ))}
              </CardContent>
            )}
          </Card>
        ))
      )}
    </div>
  );
}