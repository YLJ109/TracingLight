'use client';

import { Label as UiLabel } from '@/i18n/locale';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import type { StudentStat } from '@/lib/assignment-stats';
import { levelLabels } from './student-levels';

interface Work { id: number; title: string; student_stats: StudentStat[] }

export function StudentSummary({ assignments }: { assignments: Work[] }) {
  const router = useRouter();
  // Aggregate all student stats across assignments
  const studentMap = new Map<number, {
    studentId: number; studentName: string; studentLevel: string;
    totalAssignments: number; completedAssignments: number;
    totalScore: number; totalFull: number; assignments: (StudentStat & { assignmentId: number; assignmentTitle: string })[];
  }>();
  assignments.forEach((asgn) => {
    (asgn.student_stats || []).forEach((ss) => {
      if (!studentMap.has(ss.studentId)) {
        studentMap.set(ss.studentId, {
          studentId: ss.studentId, studentName: ss.studentName,
          studentLevel: ss.studentLevel, totalAssignments: 0,
          completedAssignments: 0, totalScore: 0, totalFull: 0, assignments: [],
        });
      }
      const sm = studentMap.get(ss.studentId)!;
      sm.totalAssignments++;
      if (ss.status === 'completed') {
        sm.completedAssignments++;
        sm.totalScore += ss.totalScore;
        sm.totalFull += ss.totalFull;
      }
      sm.assignments.push({ ...ss, assignmentTitle: asgn.title, assignmentId: asgn.id });
    });
  });
  const studentList = Array.from(studentMap.values());

  return studentList.map((sm) => (
    <Card key={sm.studentId} className="hover:shadow-md transition-shadow cursor-pointer py-0"
      onClick={() => router.push(`/teacher/students/${sm.studentId}`)}>
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-teal-500 to-emerald-600 flex items-center justify-center text-white font-bold text-sm">
              {sm.studentName[0]}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-medium text-slate-800">{sm.studentName}</span>
                <span className={`text-xs ${levelLabels[sm.studentLevel]?.color || ''}`}>
                  <UiLabel>{levelLabels[sm.studentLevel]?.label || ''}</UiLabel>
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {sm.completedAssignments}/{sm.totalAssignments} <UiLabel>次作业已完成</UiLabel>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-6">
            <div className="text-center">
              <p className="text-xs text-slate-400"><UiLabel>综合评分</UiLabel></p>
              <p className={`text-lg font-bold font-mono ${
                sm.totalFull > 0 && (sm.totalScore / sm.totalFull) * 100 >= 75 ? 'text-green-600' :
                sm.totalFull > 0 && (sm.totalScore / sm.totalFull) * 100 >= 60 ? 'text-amber-600' : 'text-red-600'
              }`}>
                {sm.totalFull > 0 ? Math.round((sm.totalScore / sm.totalFull) * 1000) / 10 : '-'}
              </p>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </div>
        </div>
        {/* Mini progress per assignment */}
        <div className="mt-3 flex gap-2 flex-wrap">
          {sm.assignments.map(a => (
            <div key={a.assignmentId} className={`px-2 py-1 rounded text-xs ${
              a.status === 'completed' ? 'bg-green-50 text-green-700 border border-green-200' :
              a.status === 'submitted' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
              'bg-slate-50 text-slate-400 border border-slate-200'
            }`}>
              {a.assignmentTitle}
              {a.status === 'completed' && <span className="ml-1 font-mono font-bold">{a.avgScore}</span>}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  ));
}
