import { Label as UiLabel } from '@/i18n/locale';
import { useState } from 'react';
import { FileDown, Loader2, Printer, Sparkles } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import ReportMarkdown from '@/components/report-markdown';
import { Button } from "@/components/ui/button";
export function StudentReport({id,student}:{id:number;student:{real_name:string}}){
  const [report,setReport]=useState<{avg:number;avgMastery:number|null;errorCount:number;report:string}|null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");

  const generateReport = async () => {
    setReportLoading(true);
    setReportError("");
    try {
      const res = await apiFetch("/api/ai/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_id: Number(id) }),
      });
      const json = await res.json();
      if (res.ok&&json.success&&typeof json.data?.report==='string') {
        setReport(json.data);
      } else {
        setReportError(json.error || "生成失败");
      }
    } catch (e) {
      setReportError("网络错误，请重试");
    } finally {
      setReportLoading(false);
    }
  };

  // ── 学情报告导出（Word / 打印-PDF）──
  const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const reportHtml = () => {
    if (!report) return '';
    const stu=student;
    const paragraphs = report.report.split('\n').filter(Boolean)
      .map((line: string) => `<p style="margin:6px 0;">${escapeHtml(line)}</p>`).join('');
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>学情分析报告</title></head>
<body style="font-family:'Microsoft YaHei',SimSun,sans-serif;max-width:760px;margin:24px auto;color:#222;">
  <h1 style="text-align:center;font-size:20px;border-bottom:2px solid #08786f;padding-bottom:10px;">AI 学情分析报告</h1>
  <p style="text-align:center;color:#666;font-size:12px;margin:8px 0 16px;">
    学生：${escapeHtml(stu.real_name || '')} ｜ 平均 ${report.avg} 分 ｜ 知识点平均得分率 ${report.avgMastery == null ? '—' : report.avgMastery+'%'} ｜ 错题 ${report.errorCount} 题
  </p>
  ${paragraphs}
  <p style="margin-top:24px;text-align:right;color:#999;font-size:11px;">溯光 TracingLight · 生成于 ${new Date().toLocaleString('zh-CN')}</p>
</body></html>`;
  };

  const exportReportWord = () => {
    const blob = new Blob(['\ufeff', reportHtml()], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `学情报告_${(student?.real_name || '学生').replace(/[\\/:*?"<>|]/g, '_')}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printReport = () => {
    const w = window.open('', '_blank');
    if(!w){setReportError('浏览器拦截了打印窗口，请允许弹窗后重试');return;}
    w.document.write(reportHtml());
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  };

  return <>
    <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&_button]:grow">
        <Button
          onClick={generateReport}
          disabled={reportLoading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-sm hover:opacity-90 disabled:opacity-60"
        >
          {reportLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <UiLabel>{reportLoading ? '生成中…' : 'AI 生成学情报告'}</UiLabel>
        </Button>
        {report && (
          <>
            <Button
              onClick={exportReportWord}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-white px-3 py-2 text-sm font-medium text-primary hover:bg-primary/10"
            >
              <FileDown className="w-4 h-4" /> <UiLabel>导出 Word</UiLabel>
            </Button>
            <Button
              onClick={printReport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-white px-3 py-2 text-sm font-medium text-primary hover:bg-primary/10"
            >
              <Printer className="w-4 h-4" /> <UiLabel>打印 / PDF</UiLabel>
            </Button>
          </>
        )}
      </div>

      {/* AI 学情报告 */}
      {reportError && (
        <p role="alert" className="w-full text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">{reportError}</p>
      )}
      {report && (
        <Card className="w-full">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              <UiLabel>AI 学情分析报告</UiLabel>
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-xs"><UiLabel>平均</UiLabel> {report.avg} <UiLabel>分</UiLabel></Badge>
              <Badge variant="outline" className="text-xs"><UiLabel>知识点平均得分率</UiLabel> {report.avgMastery == null ? '—' : report.avgMastery+'%'}</Badge>
              <Badge variant="outline" className="text-xs"><UiLabel>错题</UiLabel> {report.errorCount} <UiLabel>题</UiLabel></Badge>
            </div>
          </CardHeader>
          <CardContent>
            <ReportMarkdown content={report.report} />
          </CardContent>
        </Card>
      )}

  </>;
}
