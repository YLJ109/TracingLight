import { Label as UiLabel, useUiText } from '@/i18n/locale';
import type { Archive } from './use-profile-charts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty,StatRow,rankDisplay } from './profile-metrics';
import { FileText, Layers, Sparkles, Trophy } from 'lucide-react';
export function ProfileHistory({profile,tab,courseId,setCourseId}:{
  profile:Archive;tab:string;courseId:string;setCourseId:(id:string)=>void;
}){
  const uiText=useUiText();
  const {student}=profile;
  return <>
      {/* —— 稳定性 —— */}
      {tab === 'stability' && (
        <div className="grid gap-4 grid-cols-1 lg:grid-cols-3">
          <Card>
            <CardContent className="p-6">
              <p className="text-xs text-muted-foreground mb-1"><UiLabel>学习稳定性</UiLabel></p>
              <p className="text-2xl font-bold text-foreground">{profile.stability.level}</p>
              <p className="text-xs text-muted-foreground mt-1.5"><UiLabel>得分波动</UiLabel> {profile.stability.scoreStd}<UiLabel>%（标准差）</UiLabel></p>
              <div className="mt-3 h-2.5 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(8, Math.min(100, 100 - profile.stability.scoreStd))}%` }} />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6">
              <p className="text-xs text-muted-foreground mb-1"><UiLabel>粗心失分占比</UiLabel></p>
              <p className="text-2xl font-bold text-amber-600">{profile.stability.carelessRatio}%</p>
              <p className="text-xs text-muted-foreground mt-1.5"><UiLabel>来自计算错误 / 粗心 / 未作答类错题</UiLabel></p>
              {profile.stability.carelessRatio > 15 && <p className="text-xs text-red-500 mt-2"><UiLabel>建议：做题后复查，重点演练易错计算步骤</UiLabel></p>}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6">
              <p className="text-xs text-muted-foreground mb-1"><UiLabel>已评测作业次数</UiLabel></p>
              <p className="text-2xl font-bold text-blue-600">{profile.stability.judgedAssignments} <UiLabel>次</UiLabel></p>
              <p className="text-xs text-muted-foreground mt-1.5"><UiLabel>用于评估分数波动范围</UiLabel></p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* —— 成长时间线 —— */}
      {tab === 'growth' && (
        <Card>
          <CardContent className="p-6">
            {profile.growthTimeline.length ? (
              <div className="relative border-l-2 border-slate-100 pl-5 space-y-4">
                {profile.growthTimeline.map((item, i) => (
                  <div key={i} className="relative">
                    <span className={`absolute -left-[27px] top-1 w-3 h-3 rounded-full border-2 border-white ${item.type === 'qa' ? 'bg-violet-500' : item.type === 'exam' ? 'bg-rose-500' : 'bg-teal-500'}`} />
                    <div className="flex items-center gap-2">
                      {item.type === 'qa' ? <Sparkles className="w-4 h-4 text-primary" /> : item.type === 'exam' ? <Trophy className="w-4 h-4 text-amber-500" /> : <FileText className="w-4 h-4 text-teal-500" />}
                      <p className="text-sm font-medium text-foreground">{item.title}</p>
                      <span className="text-[11px] text-muted-foreground">{formatDate(item.ts)}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">{item.desc}</p>
                  </div>
                ))}
              </div>
            ) : (
              <Empty text={uiText("暂无成长记录：完成一份作业或向 AI 老师提问后，这里会出现进度反馈")} />
            )}
          </CardContent>
        </Card>
      )}

      {/* —— 基础与课程 —— */}
      {tab === 'profile' && (
        <Card>
          <CardContent className="p-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
              <StatRow label={uiText("姓名")} value={student.real_name || '-'} />
              <StatRow label={uiText("专业")} value={student.majorName || '-'} />
              <StatRow label={uiText("班级")} value={student.className || '-'} />
              <StatRow label={uiText("班级排名")} value={rankDisplay(student.classRank, student.classTotal) + (student.classRank && student.classTotal ? ` (前 ${Math.max(1, Math.ceil(student.classRank / student.classTotal * 100))}%)` : '')} color="text-foreground" />
            </div>
            <p className="text-sm font-medium text-foreground mb-2 flex items-center gap-1.5"><Layers className="w-4 h-4 text-teal-500" /><UiLabel>本学期课程</UiLabel></p>
            {profile.courses.length ? (
              <div className="flex flex-wrap gap-2">
                {profile.courses.map((c) => (
                  <button key={c.id} onClick={() => setCourseId(String(c.id))} className={`px-3 py-1.5 rounded-lg text-sm ${courseId === String(c.id) ? 'bg-primary text-white' : 'bg-slate-100 text-foreground hover:bg-slate-200'}`}>{c.name}</button>
                ))}
              </div>
            ) : <Empty text={uiText("暂无课程")} />}
          </CardContent>
        </Card>
      )}

  </>;
}

function formatDate(ts: string) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(0, 10);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
