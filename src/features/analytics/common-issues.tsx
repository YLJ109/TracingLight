import { Label as UiLabel } from '@/i18n/locale';
import { Sparkles, CheckCircle2 } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { errorTypeLabel } from './teaching-insights';
import type { CommonIssuesData } from './types';

export function CommonIssues({aiData}:{aiData:CommonIssuesData}) {
  return (
    <>
      {/* AI 汇总 */}
      {aiData.summary && (
        <Card className="bg-accent/50">
          <CardContent className="space-y-2">
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              <FeatureIcon name="light" className="size-6"/><UiLabel>教师行动建议</UiLabel>
              {aiData.aiGenerated
                ? <Badge variant="outline" className="border-primary/20 text-xs text-primary"><UiLabel>AI 生成</UiLabel></Badge>
                : <Badge variant="outline" className="text-xs text-muted-foreground"><UiLabel>本地智能</UiLabel></Badge>}
            </p>
            <p className="mt-2 leading-relaxed">{aiData.summary}</p>
          </CardContent>
        </Card>
      )}

      {/* 共性问题 */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><FeatureIcon name="report" className="size-6"/><UiLabel>全班共性问题清单</UiLabel></CardTitle>
          <CardDescription><UiLabel>按知识点聚合错题与掌握度，识别最需要重点讲解的共性问题</UiLabel></CardDescription>
        </CardHeader>
        <CardContent>
          {aiData.issues.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center"><UiLabel>暂无共性薄弱点，全班掌握情况良好</UiLabel></p>
          ) : (
            <div className="space-y-3">
              {aiData.issues.map((it, i: number) => (
                <div key={i} className="p-4 rounded-xl border border-border bg-slate-50/50">
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <Badge className="bg-amber-100 text-amber-800 border-amber-200">{i + 1}</Badge>
                    <span className="font-medium text-slate-800">{it.knowledgePointName}</span>
                    <Badge variant="outline" className="text-xs text-muted-foreground">{it.courseName}</Badge>
                    <span className="text-xs text-rose-600 ml-auto">{it.affectedStudents} <UiLabel>名同学出错 · 平均掌握度</UiLabel> {Math.round(it.avgMastery)}%</span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <Badge className="bg-slate-100 text-slate-600 border-border"><UiLabel>错题</UiLabel> {it.errorCount} <UiLabel>道</UiLabel></Badge>
                    <Badge className="bg-rose-50 text-rose-700 border-rose-200"><UiLabel>{errorTypeLabel(it.topErrorType) || '其他'}</UiLabel></Badge>
                  </div>
                  {it.actionSuggestion && (
                    <p className="mt-2 text-sm text-teal-800 flex gap-1"><Sparkles className="w-3.5 h-3.5 text-teal-500 mt-0.5 shrink-0" />{it.actionSuggestion}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 临界生预警 */}
      <div className="grid grid-cols-1 min-[1180px]:grid-cols-[7fr_5fr] gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><FeatureIcon name="notification" className="size-6"/><UiLabel>临界生预警</UiLabel></CardTitle>
            <CardDescription><UiLabel>持续薄弱、复习滞后或表现下滑，建议教师重点关注</UiLabel></CardDescription>
          </CardHeader>
          <CardContent>
            {aiData.atRisk.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center"><UiLabel>暂无需要特别关注的学生</UiLabel></p>
            ) : (
              <div className="space-y-3">
                {aiData.atRisk.map((s) => (
                  <div key={s.studentId} className="p-3 rounded-xl border border-border bg-card">
                    <div className="flex items-center justify-between">
                      <p className="font-medium text-slate-800">{s.name}</p>
                      <Badge className="bg-red-100 text-red-700 border-red-200"><UiLabel>平均</UiLabel> {s.avgScore}<UiLabel>分</UiLabel></Badge>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
                      {s.reasons.length > 0 && s.reasons.map((r: string, ri: number) => <p key={ri}>· {r}</p>)}
                      <p><UiLabel>错题</UiLabel> {s.errorCount} <UiLabel>道 · 解决率</UiLabel> {s.errorResolutionRate}%</p>
                    </div>
                    {s.aiDiagnosis && (
                      <p className="mt-2 text-xs text-red-700 bg-white/60 rounded-lg p-2">{s.aiDiagnosis}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* 建议下一步 */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><FeatureIcon name="compass" className="size-6"/><UiLabel>建议下一步</UiLabel></CardTitle>
            <CardDescription><UiLabel>基于共性问题给出的课堂/作业建议</UiLabel></CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {aiData.issues.slice(0, 5).length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center"><UiLabel>暂无建议</UiLabel></p>
            ) : (
              <>
                {aiData.issues.slice(0, 5).map((it, i: number) => (
                  <p key={i} className="text-sm text-slate-600 flex gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span><UiLabel>重点回顾「</UiLabel>{it.knowledgePointName}<UiLabel>」，可发起针对该知识点的专项练习覆盖</UiLabel> {it.affectedStudents} <UiLabel>名同学</UiLabel></span>
                  </p>
                ))}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
