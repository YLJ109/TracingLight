"use client";

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { MetricStrip } from '@/components/ui/workspace';
import { BackButton } from '@/components/ui/back-button';
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useParams } from 'next/navigation';
import { AsyncState } from '@/components/ui/async-state';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { Participation } from '@/features/analytics/participation';
import { StudentCharts,type StudentDetail } from '@/features/analytics/student-charts';
import { StudentReport } from '@/features/analytics/student-report';

const levelConfig: Record<string, { label: string; color: string; bg: string }> = {
  top: { label: "学霸层", color: "text-blue-700", bg: "bg-blue-50 border-blue-200" },
  medium: { label: "中等层", color: "text-yellow-700", bg: "bg-yellow-50 border-yellow-200" },
  weak: { label: "提升层", color: "text-red-700", bg: "bg-red-50 border-red-200" },
};

export default function StudentDetailPage() {
  const uiText=useUiText();

  const {id}=useParams<{id:string}>();
  const {data:response,error,refresh}=useWorkspaceData<{data:StudentDetail}>('/api/teacher/students/'+id);
  const data=response?.data;
  if(!data||error)return <AsyncState state={error?'error':'loading'} error={uiText(error)} onRetry={refresh}/>;
  const {student,assignmentHistory,avgScore,masteredErrors,pendingErrors}=data;
  const level=levelConfig[student.student_level??'']??{label:'未分层',bg:'bg-muted',color:'text-muted-foreground'};
  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <BackButton />
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-accent flex items-center justify-center text-lg font-bold text-primary">
              {student.real_name?.slice(-1) || "?"}
            </div>
            <div>
              <h1 className="page-title">{student.real_name}</h1>
              <div className="flex items-center gap-2 mt-1">
                <Badge className={cn("text-xs", level.bg, level.color)}>
                  <UiLabel>{level.label}</UiLabel>
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {student.className} · {student.username}
                </span>
              </div>
            </div>
          </div>
        </div>

        <StudentReport key={student.id} id={student.id} student={student}/>
      </div>
      <MetricStrip items={[
        {label:'平均得分率',value:assignmentHistory.some(a=>a.fullScore>0)?avgScore+'%':'—'},
        {label:'完成作业',value:assignmentHistory.filter(a=>a.status==='completed').length},
        {label:'待复习错题',value:pendingErrors},
        {label:'已掌握错题',value:masteredErrors},
      ]}/>

      <Participation key={student.id} id={student.id}/>
      <StudentCharts key={student.id} data={data}/>
    </div>
  );
}
