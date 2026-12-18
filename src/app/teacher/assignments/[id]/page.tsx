'use client';

import { Label as UiLabel, localMessage } from '@/i18n/locale';
import { AssignmentOperations } from '@/features/assignments/assignment-operations';
import { scoreDistribution } from '@/lib/assignment-stats';
import { formatDateRange } from '@/lib/date';
import { apiFetch } from '@/lib/api-fetch';
import { gradeClass } from '@/lib/grading-job-client';
import { useGradingRecovery } from '@/lib/use-grading-recovery';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { MetricStrip } from '@/components/ui/workspace';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  CheckCircle2, Users, FileText, Sparkles,
  BookOpen, TrendingUp, AlertCircle, Eye, Loader2, BarChart3, Send, BellRing, Download, RotateCcw
} from 'lucide-react';
import { BackButton } from '@/components/ui/back-button';
import { toast } from 'sonner';

import { PhaseBadge, type AssignmentTiming } from '@/features/assignments/phase';

interface AssignmentDetail extends AssignmentTiming {
  course_id: number;
  id: number;
  title: string;
  description: string;
  course: { name: string };
  total_score: number;
  start_time: string;
  end_time: string;
  status: string;
  allow_resubmit?: boolean;
  question_ids: number[];
  question_scores?: Record<number,number> | null;
  questions: Array<{
    id: number;
    content: string;
    question_type: string;
    difficulty: string;
    answer: string;
    default_score: number;
    knowledge_point: { name: string } | null;
  }>;
  submissions: Array<{
    student_id: number;
    real_name: string;
    student_level: string;
    is_submitted: boolean;
    total_score: number | null;
    graded_count: number;
    total_questions: number;
  }>;
}

const levelConfig: Record<string, { label: string; className: string }> = {
  top: { label: '全优层', className: 'bg-yellow-100 text-yellow-700' },
  medium: { label: '勤奋中等层', className: 'bg-blue-100 text-blue-700' },
  weak: { label: '提升层', className: 'bg-red-100 text-red-700' },
};

const typeLabels: Record<string, string> = {
  single_choice: '单选题', multiple_choice: '多选题', multi_choice: '多选题',
  judgment: '判断题', fill_blank: '填空题', short_answer: '简答题', essay: '论述题',
  code: '编程题', concept_confusion: '概念混淆', calculation_error: '计算错误',
  logic_error: '逻辑错误', knowledge_missing: '知识缺失', careless: '粗心大意', empty: '未作答',
};

const difficultyConfig: Record<string, string> = {
  easy: 'bg-green-100 text-green-700',
  medium: 'bg-amber-100 text-amber-700',
  hard: 'bg-red-100 text-red-700',
};

// 客观题题型（与后端 objective-grading 的 OBJECTIVE_TYPES 保持一致）。
function fmt(n: number): string {
  return Number.isInteger(n) ? n.toString() : parseFloat(n.toFixed(2)).toString();
}

export default function TeacherAssignmentDetailPage() {
  const params = useParams();
  const router = useRouter();
  const assignmentId = params.id as string;
  const [detail, setDetail] = useState<AssignmentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('submissions');
  const [gradesPublished, setGradesPublished] = useState<boolean | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [reopening, setReopening] = useState(false);

  const [retry,setRetry] = useState(0);
  const [error,setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setDetail(null);
    setGradesPublished(null);
    apiFetch(`/api/teacher/assignments/${assignmentId}/questions`, {signal:request.signal})
      .then(response=>response.json())
      .then(data=>{
        if (request.signal.aborted) return;
        if (!data.success) { setError(data.error || '作业加载失败'); return; }
        setDetail(data.data);
        setGradesPublished(!!Number(data.data.grades_published));
      })
      .catch(()=>{if (!request.signal.aborted) setError('作业加载失败，请检查网络');})
      .finally(()=>{if (!request.signal.aborted) setLoading(false);});
    return ()=>request.abort();
  }, [assignmentId,retry]);

  const [submittingBatch, setSubmittingBatch] = useState(false);
  const gradingRequest = useRef<AbortController | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  useEffect(() => {
    setSubmittingBatch(false);
    setPendingCount(0);
    return () => { gradingRequest.current?.abort(); gradingRequest.current = null; };
  }, [assignmentId]);
  const remaining = useGradingRecovery(() => setRetry(n=>n+1), Number(assignmentId));
  const handleBatchGrade = useCallback(async () => {
    if (!detail || remaining || submittingBatch) return;
    const ungraded = detail.submissions.filter(s => s.is_submitted && s.graded_count < s.total_questions);
    if (ungraded.length === 0) return;

    if (gradingRequest.current) return;
    const request = new AbortController();
    gradingRequest.current = request;
    setSubmittingBatch(true);
    try {
      await gradeClass(detail.id, ungraded.map(s => s.student_id), request.signal, setPendingCount);
    } catch (error) {
      if (!request.signal.aborted) toast.error(localMessage(error instanceof Error ? error.message : '批改失败'));
    } finally {
      if (!request.signal.aborted) {
        gradingRequest.current = null;
        setSubmittingBatch(false);
        setPendingCount(0);
        setRetry(n=>n+1);
      }
    }
  }, [detail, remaining, submittingBatch]);

  // 一键发布成绩：发布后学生端即可查看批改结果/分数
  const handlePublishGrades = useCallback(async () => {
    setPublishing(true);
    try {
      const res = await apiFetch(`/api/teacher/assignments/${assignmentId}/publish-grades`, { method: 'POST' });
      const json = await res.json();
      if (json.success) {
        setGradesPublished(true);
        toast.success(localMessage('成绩已发布，学生现在可以查看批改结果'));
      } else {
        toast.error(localMessage('发布失败：' + (json.error || '未知错误')));
      }
    } catch {
      toast.error(localMessage('发布失败，请稍后重试'));
    } finally {
      setPublishing(false);
    }
  }, [assignmentId]);

  // 补交 / 重开提交（C6）：已截止作业可由教师开启补交，学生在截止时间后仍可提交
  const handleToggleReopen = useCallback(async () => {
    if (!detail) return;
    const next = !detail.allow_resubmit;
    setReopening(true);
    try {
      const res = await apiFetch(`/api/teacher/assignments/${assignmentId}/reopen`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allow_resubmit: next }),
      });
      const json = await res.json();
      if (json.success) {
        setDetail((d) => d ? { ...d, allow_resubmit: next } : d);
        toast.success(localMessage(next ? '已开启补交，学生可继续提交' : '已关闭补交，提交通道关闭'));
      } else {
        toast.error(localMessage('操作失败：' + (json.error || '未知错误')));
      }
    } catch {
      toast.error(localMessage('操作失败，请稍后重试'));
    } finally {
      setReopening(false);
    }
  }, [assignmentId, detail]);

  // 导出成绩/作答/未交名单为 CSV（浏览器 fetch+Blob 下载，携带同源凭证）
  const handleExport = useCallback(async () => {
    setExporting(true);
    try {
      const res = await apiFetch(`/api/teacher/assignments/${assignmentId}/export`, { method: 'POST' });
      if (!res.ok) {
        let msg = '导出失败';
        try { const j = await res.json(); msg = j.error || msg; } catch { /* keep default */ }
        toast.error(localMessage(msg));
        return;
      }
      const blob = await res.blob();
      // 优先使用服务端 RFC 5987 中文文件名，取不到则回退
      let filename = `${detail?.title || '作业'}_成绩导出.csv`;
      const cd = res.headers.get('Content-Disposition') || '';
      const m = cd.match(/filename\*=UTF-8''([^;]+)/i);
      if (m && m[1]) {
        try { filename = decodeURIComponent(m[1]); } catch { /* keep default */ }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(localMessage('导出成功'));
    } catch {
      toast.error(localMessage('导出失败，请稍后重试'));
    } finally {
      setExporting(false);
    }
  }, [assignmentId, detail]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <AlertCircle className="w-12 h-12 text-slate-400" />
        <p role="alert"><UiLabel>{error}</UiLabel></p>
        <Button onClick={()=>setRetry(v=>v+1)}><UiLabel>重试</UiLabel></Button>
        <Button variant="outline" onClick={() => router.back()}><UiLabel>返回</UiLabel></Button>
      </div>
    );
  }

  const submittedCount = detail.submissions.filter(s => s.is_submitted).length;
  const gradedCount = detail.submissions.filter(s => s.is_submitted && s.graded_count === s.total_questions).length;
  const avgScore = detail.submissions
    .filter(s => s.is_submitted && s.graded_count === s.total_questions)
    .reduce((sum, s) => sum + (s.total_score || 0), 0) / (gradedCount || 1);
  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <BackButton />
          <div>
            <h1 className="break-all text-xl font-semibold">{detail.title}</h1>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <Badge variant="secondary" className="gap-1">
                <BookOpen className="w-3 h-3" /> {detail.course?.name}
              </Badge>
              <span className="text-sm text-slate-500">
                <UiLabel>{detail.status==='draft'?'发布时设置时间':formatDateRange(detail.start_time, detail.end_time)}</UiLabel>
              </span>
              <PhaseBadge work={detail}/>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 max-md:[&_button]:min-h-11">
          <AssignmentOperations key={detail.id} work={detail}
            canRemind={!gradesPublished && submittedCount<detail.submissions.length}
            onPublished={()=>setRetry(n=>n+1)}/>
          {detail.status!=='draft' && <>
          <Button
            variant={detail.allow_resubmit ? "outline" : "default"}
            onClick={handleToggleReopen}
            disabled={reopening}
            className={detail.allow_resubmit
              ? "gap-2 border-amber-300 text-amber-700 bg-amber-50 hover:bg-amber-100"
              : "gap-2 border-indigo-200 text-indigo-700 bg-indigo-50 hover:bg-primary/10"}
          >
            {reopening ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
            <UiLabel>{detail.allow_resubmit ? '关闭补交' : '开启补交'}</UiLabel>
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                disabled={submittingBatch || remaining > 0 || submittedCount===gradedCount}
                variant="outline"
              >
                <Sparkles className="w-4 h-4" /> <UiLabel>{remaining || pendingCount ? `剩余 ${remaining || pendingCount} 项批改` : submittingBatch ? '批改中…' : 'AI 一键批改'}</UiLabel>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle><UiLabel>确认 AI 一键批改？</UiLabel></AlertDialogTitle>
                <AlertDialogDescription>
                  <UiLabel>将对该作业中已提交但尚未完成批改的学生作答发起 AI 批量批改。批改结果会写入成绩，发布前学生不可见，操作不可一键撤销。</UiLabel>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel><UiLabel>取消</UiLabel></AlertDialogCancel>
                <AlertDialogAction onClick={handleBatchGrade}><UiLabel>确认批改</UiLabel></AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button
            onClick={handleExport}
            disabled={exporting}
            variant="outline"
            className="gap-2"
          >
            {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} <UiLabel>导出成绩</UiLabel>
          </Button>
          {gradesPublished ? (
            <Badge className="gap-1.5 h-9 px-4 bg-emerald-50 text-emerald-700 border-emerald-200 text-sm font-medium">
              <BellRing className="w-4 h-4" /> <UiLabel>成绩已发布</UiLabel>
            </Badge>
          ) : gradesPublished === null ? null : (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  disabled={publishing}
                  className="gap-2"
                >
                  {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} <UiLabel>发布成绩</UiLabel>
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle><UiLabel>确认发布成绩？</UiLabel></AlertDialogTitle>
                <AlertDialogDescription>
                  <UiLabel>发布后，学生端将立即看到本次作业的批改分数与评语。此操作不可撤销，请确认已批改完成。</UiLabel>
                  {(() => {
                    const pending = detail.submissions.filter(s => s.is_submitted && s.graded_count < s.total_questions).length;
                    if (pending > 0) {
                      return ` 当前还有 ${pending} 名已提交但未全部批改的学生，建议完成批改后再发布。`;
                    }
                    return '';
                  })()}
                </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel><UiLabel>取消</UiLabel></AlertDialogCancel>
                  <AlertDialogAction onClick={handlePublishGrades}><UiLabel>确认发布</UiLabel></AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          </>}
        </div>
      </div>

      {/* 发布策略提示：未发布时说明自动发布规则 */}
      {detail.status!=='draft' && gradesPublished === false && (
        <div className="flex items-center gap-2 text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          <CheckCircle2 className="w-4 h-4" /> <UiLabel>批改完成后，请复核成绩并点击「发布成绩」。</UiLabel>
        </div>
      )}

      <MetricStrip items={[
        {label:'班级人数',value:detail.submissions.length},
        {label:'已交作业',value:submittedCount},
        {label:'待批改',value:submittedCount-gradedCount},
        {label:'已批改',value:gradedCount},
        {label:'班级均分',value:gradedCount?avgScore.toFixed(1):'—'},
      ]}/>
      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid w-full max-w-md grid-cols-3">
          <TabsTrigger value="overview" className="gap-2">
            <FileText className="w-4 h-4" /> <UiLabel>题目概览</UiLabel>
          </TabsTrigger>
          <TabsTrigger value="submissions" className="gap-2">
            <Users className="w-4 h-4" /> <UiLabel>学生提交</UiLabel>
          </TabsTrigger>
          <TabsTrigger value="stats" className="gap-2">
            <BarChart3 className="w-4 h-4" /> <UiLabel>成绩统计</UiLabel>
          </TabsTrigger>
        </TabsList>

        {/* Questions Overview */}
        <TabsContent value="overview" className="mt-4 space-y-3">
          {detail.questions.map((q, idx) => (
            <Card key={q.id} className="py-0">
              <CardContent className="p-4">
                <div className="flex items-start gap-4">
                  <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-sm font-bold text-primary shrink-0">
                    {idx + 1}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-2">
                      <Badge className={typeLabels[q.question_type] ? 'bg-slate-100 text-slate-700' : 'bg-slate-100'} variant="secondary">
                        <UiLabel>{typeLabels[q.question_type] || '其他题型'}</UiLabel>
                      </Badge>
                      <Badge className={difficultyConfig[q.difficulty] || 'bg-slate-100'} variant="secondary">
                        <UiLabel>{q.difficulty === 'easy' ? '简单' : q.difficulty === 'medium' ? '中等' : '困难'}</UiLabel>
                      </Badge>
                      <span className="text-sm text-slate-400">{detail.question_scores?.[q.id] ?? q.default_score} <UiLabel>分</UiLabel></span>
                    </div>
                    <p className="text-sm text-slate-700 whitespace-pre-wrap line-clamp-3">{q.content}</p>
                    <div className="flex items-center gap-3 mt-3 pt-3 border-t border-slate-100">
                      <span className="text-xs text-slate-500">
                        <span className="font-medium"><UiLabel>答案：</UiLabel></span>
                        <span className="text-green-600 font-mono">{q.answer}</span>
                      </span>
                      {q.knowledge_point && (
                        <Badge variant="outline" className="text-xs">{q.knowledge_point.name}</Badge>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Student Submissions */}
        <TabsContent value="submissions" className="mt-4">
          <Card className="overflow-hidden py-0">
            <Table>
              <TableHeader><TableRow>
                {['姓名','学习层次','提交状态','已批题数','成绩','操作'].map(label=><TableHead key={label}><UiLabel>{label}</UiLabel></TableHead>)}
              </TableRow></TableHeader>
              <TableBody>
                {detail.submissions.map(sub=>{
                  const complete = sub.is_submitted && sub.total_questions > 0 && sub.graded_count === sub.total_questions;
                  return <TableRow key={sub.student_id}>
                    <TableCell className="font-medium">{sub.real_name}</TableCell>
                    <TableCell>{levelConfig[sub.student_level]?.label || sub.student_level || '—'}</TableCell>
                    <TableCell><Badge variant="secondary" className={complete?'bg-emerald-50 text-emerald-800':sub.is_submitted?'bg-amber-50 text-amber-800':''}>
                      <UiLabel>{complete?'已批改':sub.is_submitted?'待批改':'未提交'}</UiLabel>
                    </Badge></TableCell>
                    <TableCell className="tabular-nums">{sub.graded_count} / {sub.total_questions}</TableCell>
                    <TableCell className="tabular-nums">{sub.total_score === null?'—':fmt(sub.total_score)+' / '+fmt(detail.total_score)}</TableCell>
                    <TableCell className="py-1"><Button variant="ghost" size="sm" onClick={()=>router.push(`/teacher/assignments/${detail.id}/grade?studentId=${sub.student_id}`)}><Eye/><UiLabel>查看</UiLabel></Button></TableCell>
                  </TableRow>;
                })}
                {!detail.submissions.length && <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground"><UiLabel>课程暂无学生</UiLabel></TableCell></TableRow>}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* Stats */}
        <TabsContent value="stats" className="mt-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base"><UiLabel>得分率分布</UiLabel></CardTitle></CardHeader>
              <CardContent>
                {(() => {
                  const ranges = scoreDistribution(detail.submissions.flatMap(s =>
                    s.total_score === null ? [] : [s.total_score]), detail.total_score);
                  const maxCount = Math.max(1, ...ranges.map(r => r.count));
                  return ranges.map(r => {
                    const count = r.count;
                    return (
                      <div key={r.label} className="flex items-center gap-3 mb-3">
                        <span className="text-sm text-slate-600 w-16"><UiLabel>{r.label}</UiLabel></span>
                        <div className="flex-1 bg-slate-100 rounded-full h-6 overflow-hidden">
                          <div className={`h-full ${r.color} rounded-full transition-all flex items-center justify-end pr-2`}
                            style={{ width: `${(count / maxCount) * 100}%` }}>
                            {count > 0 && <span className="text-xs text-white font-medium">{count}<UiLabel>人</UiLabel></span>}
                          </div>
                        </div>
                      </div>
                    );
                  });
                })()}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-base"><UiLabel>分层表现</UiLabel></CardTitle></CardHeader>
              <CardContent>
                {['top', 'medium', 'weak'].map(level => {
                  const levelStudents = detail.submissions.filter(s => s.student_level === level && s.total_score !== null);
                  const levelAvg = levelStudents.length > 0
                    ? levelStudents.reduce((sum, s) => sum + (s.total_score || 0), 0) / levelStudents.length
                    : 0;
                  return (
                    <div key={level} className="flex items-center justify-between mb-3 p-3 rounded-lg bg-slate-50">
                      <div className="flex items-center gap-2">
                        <Badge className={levelConfig[level]?.className}><UiLabel>{levelConfig[level]?.label}</UiLabel></Badge>
                        <span className="text-sm text-slate-500">{levelStudents.length}<UiLabel>人</UiLabel></span>
                      </div>
                      <span className="font-bold text-slate-800">{levelAvg.toFixed(1)}<UiLabel>分</UiLabel></span>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
