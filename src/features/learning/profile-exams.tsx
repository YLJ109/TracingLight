import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import type { Archive } from './use-profile-charts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { Empty } from './profile-metrics';
import { MetricStrip } from '@/components/ui/workspace';
import { AlertCircle, Clock, GraduationCap } from 'lucide-react';
export function ProfileExams({profile}:{profile:Archive}) {
  const uiText=useUiText();
  const exams=profile.examPerformance;
  return (
        <div className="space-y-4">
      <MetricStrip items={[
        {label:'参考考试数',value:exams?.examCount??0},
        {label:'考试平均得分率',value:exams?.examAvgPercent==null?'—':exams.examAvgPercent+'%'},
        {label:'待批主观题',value:exams?.examList.reduce((s,e)=>s+e.pending_subjective,0)??0},
      ]}/>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base font-semibold flex items-center gap-2"><FeatureIcon name="exam" className="size-6"/><UiLabel>逐场考试成绩</UiLabel></CardTitle></CardHeader>
            <CardContent className="pt-0">
              {profile.examPerformance?.examList.length ? (
                <div className="space-y-3">
                  {profile.examPerformance.examList.map((e) => (
                    <div key={e.exam_id} className="rounded-xl border border-slate-100 bg-muted/50 p-3.5">
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-violet-100 text-violet-600 flex items-center justify-center flex-shrink-0"><GraduationCap className="w-4 h-4" /></div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">{e.title}</p>
                            <p className="text-[11px] text-muted-foreground">{(e.submitted_at || '').slice(0, 10)} <UiLabel>交卷</UiLabel></p>
                          </div>
                        </div>
                        {e.percent != null ? (
                          <div className="flex items-center gap-3">
                            <div className="w-24 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                              <div className={cn('h-full rounded-full', e.percent >= 80 ? 'bg-teal-400' : e.percent >= 60 ? 'bg-amber-400' : 'bg-rose-400')} style={{ width: `${Math.min(100, e.percent)}%` }} />
                            </div>
                            <span className={cn('text-lg font-bold', e.percent >= 60 ? 'text-primary' : 'text-rose-500')}>{e.percent}%</span>
                            <span className="text-xs text-muted-foreground">{e.score} / {e.full} <UiLabel>分</UiLabel></span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-amber-600 bg-amber-50 border border-amber-100 rounded-md px-2 py-1"><Clock className="w-3 h-3" /><UiLabel>主观题待批</UiLabel> {e.pending_subjective} <UiLabel>题</UiLabel></span>
                        )}
                        {e.percent != null && e.wrong > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-md px-2 py-1"><AlertCircle className="w-3 h-3" /><UiLabel>错</UiLabel> {e.wrong} <UiLabel>题</UiLabel></span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty text={uiText("暂无已交卷的考试，参加并完成一次考试后，这里会展示你的成绩与得分率")} />
              )}
            </CardContent>
          </Card>
        </div>
  );
}
