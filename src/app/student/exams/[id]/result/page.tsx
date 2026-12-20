'use client';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { ReviewPriorities } from '@/features/exams/review-priorities';
import type { ReviewTopic } from '@/lib/exam-review';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { AsyncState } from '@/components/ui/async-state';
import { PageFrame, MetricStrip, Toolbar } from '@/components/ui/workspace';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { SetActiveNav } from '@/components/app-shell';
import { ReviewContent } from '@/features/exams/review-content';
import { formatDateTime } from '@/lib/date';
import { questionTypeLabel } from '@/lib/labels';
import { CheckCircle2, XCircle, MessageSquare } from 'lucide-react';

interface Grading {
  total_score: number | null; full_score: number; overall_comment?: string | null; status: string;
  teacher_override_score?: number | null;
  dimension_scores?: Record<string, number> | null;
  annotations?: Array<{ content?: string; type?: string; point_deduction?: number }> | null;
  unmastered_knowledge_names?: string[] | null;
  error_type?: string | null; ai_generated_probability?: number | null;
}
interface Appeal { id: number; reason: string; status: string; teacher_comment?: string | null; }
interface Item {
  question: { id: number; question_type: string; content: string; options?: any; answer?: string; analysis?: string; full_score: number } | null;
  knowledge_point_name?: string;
  student_answer: string; is_answered: boolean; grading: Grading | null; appeal: Appeal | null;
}
interface ResultData {
  can_view: boolean; reason?: string;
  review: ReviewTopic[];
  exam: { id: number; course_id:number; title: string; course_name: string; grades_published: boolean; total_score?: number; submitted_via?: string; submitted_at?: string };
  summary: { got_score: number; full_score: number; pending_count: number };
  items: Item[];
}

const QOPT = new Set(['single_choice', 'multi_choice', 'multiple_choice', 'judgment']);

export default function ExamResultPage() {
  const uiText=useUiText();
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const [filter, setFilter] = useState<'all' | 'correct' | 'wrong' | 'pending'>('all');
  const [appealQ, setAppealQ] = useState<Item | null>(null);
  const [appealReason, setAppealReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const result=useWorkspaceData<ResultData & {can_view:boolean;reason?:string}>('/api/student/exams/'+id+'/result');
  if(result.error)return <AsyncState state="error" error={uiText(result.error)} onRetry={result.refresh}/>;
  if(!result.data)return <AsyncState state="loading"/>;
  const data=result.data;
  if(!data.can_view)return <PageFrame>
    <section className="space-y-4 rounded-xl border bg-card p-6">
      <h1 className="text-xl font-semibold"><UiLabel>{data.reason==='not_published'?'已交卷，等待成绩公布':'本场考试尚未交卷'}</UiLabel></h1>
      <p className="text-sm text-muted-foreground"><UiLabel>{data.reason==='not_published'?'教师公布成绩后，可在这里复盘作答并提交申诉。':'请返回考前检查页核对作答状态。'}</UiLabel></p>
      <div className="flex gap-2"><Button onClick={()=>router.push('/student/exams')}><UiLabel>返回考试列表</UiLabel></Button>
        <Button variant="outline" onClick={()=>void result.refresh()}><UiLabel>刷新状态</UiLabel></Button></div>
    </section>
  </PageFrame>;
  if (!data || !data.summary || !data.exam) return <div className="min-h-screen flex items-center justify-center text-muted-foreground"><UiLabel>暂无结果</UiLabel></div>;

  const optionsToText = (q: Item['question']) => {
    const list = q && Array.isArray(q.options) ? (q.options as Array<{ key: string; text: string }>) : [];
    const forKeys = (keys: string) => (keys || '').split(',').filter(Boolean).map((k) => { const o = list.find((x) => x.key === k); return o ? `${o.key}. ${o.text}` : k; }).join('；');
    return forKeys;
  };

  const submitAppeal = async () => {
    if (!appealQ?.question || !appealReason.trim()) return toast.error(localMessage('请填写申诉原因'));
    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/student/exams/${id}/appeal`, { method: 'POST', body: JSON.stringify({ question_id: appealQ.question.id, reason: appealReason }) });
      const j = await res.json();
      if (res.ok) { toast.success(localMessage('申诉已提交，等待老师复核')); setAppealQ(null); setAppealReason(''); void result.refresh(); }
      else toast.error(localMessage(j.error || '提交失败'));
    } catch { toast.error(localMessage('网络异常')); }
    setSubmitting(false);
  };

  const percent = data.summary.full_score ? Math.round((data.summary.got_score / data.summary.full_score) * 100) : 0;

  const DIM_LABEL: Record<string, string> = {
    knowledge_accuracy: '知识准确', logic_completeness: '逻辑完整', expression_clarity: '表达清晰', expansion: '拓展深度',
  };
  // 每题状态分类，用于筛选栏
  const itemState = (g: Grading | null, correct: boolean, graded: boolean) => (graded ? (correct ? 'correct' : 'wrong') : 'pending');
  const filteredItems = data.items.filter((it) => {
    if (filter === 'all') return true;
    const g = it.grading;
    const gFull = g?.full_score ?? it.question?.full_score ?? 0;
    const gScore = g && g.status === 'completed' ? g.total_score : null;
    const graded = gScore != null;
    const correct = graded && gScore != null && gScore >= gFull;
    return itemState(g, correct, graded) === filter;
  });

  const FILTER_TABS: Array<{ key: 'all' | 'correct' | 'wrong' | 'pending'; label: string; cls: string }> = [
    { key: 'all', label: '全部', cls: 'text-slate-600' },
    { key: 'correct', label: '答对', cls: 'text-emerald-600' },
    { key: 'wrong', label: '答错', cls: 'text-red-500' },
    { key: 'pending', label: '待批', cls: 'text-amber-600' },
  ];

  return (
    <PageFrame>
      <SetActiveNav href="/student/exams" />
      <Toolbar>
        <Button variant="outline" onClick={()=>router.push('/student/exams')}><UiLabel>返回考试列表</UiLabel></Button>
        <h1 className="break-all text-lg font-semibold">{data.exam.title}</h1>
        <span className="ml-auto text-sm text-muted-foreground">{data.exam.course_name} · {formatDateTime(data.exam.submitted_at)}</span>
      </Toolbar>
      <MetricStrip items={[
        {label:'最终得分',value:data.summary.got_score+' / '+data.summary.full_score},
        {label:'得分率',value:percent+'%'},{label:'试题数',value:data.items.length},
        {label:'申诉处理中',value:data.items.filter(item=>item.appeal?.status==='pending').length},
      ]}/>
      {!!data.review?.length && <ReviewPriorities key={id+JSON.stringify(data.review)}
        topics={data.review} examId={data.exam.id} courseId={data.exam.course_id}
        onReview={position=>{
          setFilter('wrong');
          requestAnimationFrame(()=>{
            const target = document.getElementById('review-item-'+position);
            target?.focus({preventScroll:true});
            target?.scrollIntoView({block:'start'});
          });
        }}/>}
      <div className="flex flex-wrap items-center gap-2 bg-card border border-border shadow-none rounded-xl px-3 py-2">
        {FILTER_TABS.map((t) => {
          const count = t.key === 'all'
            ? data.items.length
            : data.items.filter((it) => {
                const g = it.grading; const gf = g?.full_score ?? it.question?.full_score ?? 0;
                const gs = g && g.status === 'completed' ? g.total_score : null; const gd = gs != null; const c = gd && gs != null && gs >= gf;
                return itemState(g, c, gd) === t.key;
              }).length;
          return (
            <button key={t.key} aria-pressed={filter===t.key} onClick={() => setFilter(t.key)}
              className={`min-h-9 max-sm:min-h-11 px-2 py-1.5 rounded-lg text-sm transition-all cursor-pointer ${filter === t.key ? 'bg-primary text-primary-foreground' : `${t.cls} hover:bg-slate-100`}`}>
              <UiLabel>{t.label}</UiLabel><span className="ml-1 opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="space-y-3">
        {filteredItems.length === 0 && <p className="text-muted-foreground text-center py-8"><UiLabel>暂无该状态的题目</UiLabel></p>}
        {filteredItems.map((it) => {
          const i=data.items.indexOf(it);
          const q = it.question;
          if (!q) return null;
          const g = it.grading;
          const gFull = g?.full_score ?? q.full_score;
          const gScore = g && g.status === 'completed' ? g.total_score : null;
          const graded = gScore != null;
          const correct = gScore != null && gScore >= gFull;
          return (
            <Card key={q.id} id={'review-item-'+(i+1)} tabIndex={-1} className={`scroll-mt-3 focus-visible:outline-primary border-border shadow-none ${graded ? (correct ? 'ring-1 ring-emerald-200' : 'ring-1 ring-red-200') : 'ring-1 ring-amber-200'}`}>
              <CardContent className="p-4">
                <div className="flex items-start gap-3">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold shrink-0 ${graded ? (correct ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-600') : 'bg-amber-100 text-amber-700'}`}>{i + 1}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1.5">
                      <Badge className="text-xs bg-teal-50 text-teal-600"><UiLabel>{questionTypeLabel(q.question_type)}</UiLabel></Badge>
                      {it.knowledge_point_name && <Badge className="text-xs bg-slate-100 text-muted-foreground">{it.knowledge_point_name}</Badge>}
                      <span className="text-xs text-muted-foreground">{q.full_score}<UiLabel>分</UiLabel></span>
                      {graded ? (correct ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <XCircle className="w-4 h-4 text-red-500" />) : <Badge className="bg-amber-100 text-amber-700 text-xs"><UiLabel>待批</UiLabel></Badge>}
                      <span className="ml-auto text-sm font-semibold">{graded ? `${gScore}/${gFull}` : '—'}</span>
                    </div>
                    <p className="text-sm text-foreground mb-3">{q.content}</p>

                    {/* 选项类题目：逐项高亮「你的选择 vs 正确选项」 */}
                    {QOPT.has(q.question_type) && (
                      <div className="space-y-2">
                        {Array.isArray(q.options) && (q.options as Array<{ key: string; text: string }>).map((o) => {
                          const mySel = String(it.student_answer || '').split(',').includes(o.key);
                          const correctKey = String(q.answer || '').split(',').includes(o.key);
                          const cls = correctKey ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : (mySel ? 'border-red-300 bg-red-50 text-red-600' : 'border-slate-100 bg-slate-50 text-muted-foreground');
                          return (
                            <div key={o.key} className={`border rounded-lg px-3 py-1.5 text-sm flex items-center gap-2 ${cls}`}>
                              <span className="font-medium">{o.key}.</span><span className="flex-1">{o.text}</span>
                              {correctKey && <span className="text-xs text-emerald-600"><UiLabel>正确答案</UiLabel></span>}
                              {mySel && !correctKey && <span className="text-xs text-red-500"><UiLabel>你的选择</UiLabel></span>}
                            </div>
                          );
                        })}
                        {it.is_answered && <p className="text-xs text-muted-foreground"><UiLabel>你的作答：</UiLabel>{it.student_answer}　<UiLabel>参考：</UiLabel>{q.answer}</p>}
                      </div>
                    )}

                    {/* 主观题作答 */}
                    {!QOPT.has(q.question_type) && (
                      <div className="space-y-1.5 text-sm">
                        <p className="text-muted-foreground"><UiLabel>你的作答：</UiLabel></p>
                        <div className="p-3 rounded-lg bg-slate-50 text-foreground"><ReviewContent type={q.question_type} value={it.student_answer} /></div>
                      </div>
                    )}

                    {/* 主观题 AI 解析 + 维度分 + 薄弱知识点 */}
                    {!QOPT.has(q.question_type) && g?.overall_comment && (
                      <div className="mt-2 p-3 rounded-lg bg-indigo-50 text-sm space-y-2">
                        <p className="text-indigo-700"><span className="font-medium"><UiLabel>{g.teacher_override_score != null ? '复核评语：' : 'AI 解析与评语：'}</UiLabel></span>{g.overall_comment}</p>
                        {g.dimension_scores && Object.keys(g.dimension_scores).length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {g.teacher_override_score != null && <span className="text-xs text-slate-600"><UiLabel>AI 初评分项</UiLabel></span>}
                            {Object.entries(g.dimension_scores).map(([k, v]) => (
                              <span key={k} className="bg-white/80 rounded-md px-2 py-0.5 text-xs text-slate-600">{DIM_LABEL[k] || k} {v}<UiLabel>分</UiLabel></span>
                            ))}
                          </div>
                        )}
                        {g.unmastered_knowledge_names && g.unmastered_knowledge_names.length > 0 && (
                          <p className="text-xs text-muted-foreground"><UiLabel>薄弱知识点：</UiLabel><span className="text-amber-600">{g.unmastered_knowledge_names.join('、')}</span></p>
                        )}
                      </div>
                    )}

                    {/* 题目解析（客观题 analysis / 主观题参考答案） */}
                    {q.analysis && (
                      <div className="mt-2 p-3 rounded-lg bg-sky-50 text-sm text-slate-600"><span className="font-medium text-sky-700"><UiLabel>解析：</UiLabel></span>{q.analysis}</div>
                    )}
                    {!QOPT.has(q.question_type) && q.answer && graded && !correct && (
                      <div className="mt-2 p-3 rounded-lg bg-emerald-50 text-sm text-emerald-700"><span className="font-medium"><UiLabel>参考答案：</UiLabel></span><ReviewContent type={q.question_type} value={q.answer} reference /></div>
                    )}

                    {/* 申诉入口 */}
                    {it.appeal ? (
                      <Badge className={`mt-3 ${it.appeal.status === 'pending' ? 'bg-amber-100 text-amber-700' : it.appeal.status === 'resolved' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-muted-foreground'}`}>
                        <UiLabel>{it.appeal.status === 'pending' ? '申诉审核中' : it.appeal.status === 'resolved' ? '申诉已通过' : '申诉已驳回'}</UiLabel>
                        {it.appeal.teacher_comment && `：${it.appeal.teacher_comment}`}
                      </Badge>
                    ) : (
                      (!graded || !correct) && data.summary.pending_count === 0 && (
                        <Button variant="outline" size="sm" className="mt-3 gap-1 text-muted-foreground" onClick={() => { setAppealQ(it); setAppealReason(''); }}>
                          <MessageSquare className="w-3.5 h-3.5" /><UiLabel>对本题申诉</UiLabel>
                        </Button>
                      )
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog open={!!appealQ} onOpenChange={(o) => !o && setAppealQ(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle><UiLabel>成绩申诉</UiLabel></DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground mb-2"><UiLabel>请说明你认为判分有误的原因，老师将进行复核。</UiLabel></p>
          <Textarea rows={4} value={appealReason} onChange={(e) => setAppealReason(e.target.value)} placeholder={uiText("例如：本题我的答案与参考答案含义一致，应为满分…")} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setAppealQ(null)}><UiLabel>取消</UiLabel></Button>
            <Button className="bg-primary" onClick={submitAppeal} disabled={submitting}><UiLabel>{submitting ? '提交中…' : '提交申诉'}</UiLabel></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageFrame>
  );
}
