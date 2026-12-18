import { Label as UiLabel, useUiText } from '@/i18n/locale';
import type { ParticipationScore } from '@/services/participation.service';
import { Progress } from '@/components/ui/progress';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { AsyncState } from '@/components/ui/async-state';

export function Participation({id}:{id:number}){
  const uiText=useUiText();
  const {data,error,refresh}=useWorkspaceData<{data:ParticipationScore}>('/api/teacher/students/'+id+'/participation');
  const participation=data?.data;
  if(error||!participation)return <AsyncState state={error?'error':'loading'} minHeight="h-28" error={uiText(error)} onRetry={refresh}/>;
  return <section className="rounded-xl border bg-card p-4 shadow-xs">
    <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold"><UiLabel>平时表现</UiLabel></h2>
      <span className="text-xs text-muted-foreground"><UiLabel>近</UiLabel> {participation.windowDays} <UiLabel>天 · 满分 100</UiLabel></span>
    </header>
    <div className="grid gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <div className="flex flex-col items-center justify-center">
                <div className="relative w-20 h-20">
                  <svg color="var(--primary)" viewBox="0 0 36 36" className="w-20 h-20 -rotate-90">
                    <circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--muted)" strokeWidth="3.5" />
                    <circle
                      cx="18" cy="18" r="15.9" fill="none" stroke="currentColor" strokeWidth="3.5"
                      strokeLinecap="round" strokeDasharray={`${participation.score} 100`}
                    />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center text-lg font-bold text-primary">
                    {participation.score}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground mt-1"><UiLabel>综合得分</UiLabel></span>
              </div>
              <div className="flex flex-col gap-2.5 min-w-0">
                <div className="flex items-center gap-3">
                  <span className="w-16 shrink-0 text-xs text-muted-foreground"><UiLabel>签到率</UiLabel></span>
                  <Progress value={participation.signinRate} className="h-2 flex-1" />
                  <span className="w-36 shrink-0 text-right text-xs tabular-nums whitespace-nowrap text-muted-foreground">{participation.signinDays}/{participation.windowDays} <UiLabel>天 ·</UiLabel> {participation.signinRate}%</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-16 shrink-0 text-xs text-muted-foreground"><UiLabel>作业完成</UiLabel></span>
                  <Progress value={participation.homeworkRate} className="h-2 flex-1" />
                  <span className="w-36 shrink-0 text-right text-xs tabular-nums whitespace-nowrap text-muted-foreground">{participation.submittedCount}/{participation.assignedCount} <UiLabel>份 ·</UiLabel> {participation.homeworkRate}%</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-16 shrink-0 text-xs text-muted-foreground"><UiLabel>阅读投入</UiLabel></span>
                  <Progress value={participation.readingScore * 4} className="h-2 flex-1" />
                  <span className="w-36 shrink-0 text-right text-xs tabular-nums whitespace-nowrap text-muted-foreground">{participation.readingMinutes} <UiLabel>分钟 ·</UiLabel> {participation.readingScore}<UiLabel>/25 分</UiLabel></span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-16 shrink-0 text-xs text-muted-foreground"><UiLabel>讨论贡献</UiLabel></span>
                  <Progress value={participation.discussionContribution * (100 / 15)} className="h-2 flex-1" />
                  <span className="w-36 shrink-0 text-right text-xs tabular-nums whitespace-nowrap text-muted-foreground">{participation.postCount} <UiLabel>帖 ·</UiLabel> {participation.replyCount} <UiLabel>回 ·</UiLabel> {participation.discussionContribution}<UiLabel>/15 分</UiLabel></span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-16 shrink-0 text-xs text-muted-foreground"><UiLabel>错题复习</UiLabel></span>
                  <Progress value={participation.reviewRate} className="h-2 flex-1" />
                  <span className="w-36 shrink-0 text-right text-xs tabular-nums whitespace-nowrap text-muted-foreground"><UiLabel>已练</UiLabel> {participation.reviewScore}<UiLabel>/10 分 · 掌握</UiLabel> {participation.reviewRate}%</span>
                </div>
              </div>

    </div>
    <p className="mt-4 border-t pt-3 text-xs leading-5 text-muted-foreground"><UiLabel>权重　签到 30% · 作业 20% · 阅读 25% · 讨论 15% · 复习 10%</UiLabel></p>
  </section>;
}
