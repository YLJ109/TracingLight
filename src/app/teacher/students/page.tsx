'use client';
import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { CourseContext } from '@/components/course-context';
import { Toolbar, ChoiceField, SearchField, Pager } from '@/components/ui/workspace';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { Table,TableHeader,TableBody,TableRow,TableHead,TableCell } from '@/components/ui/table';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from '@/components/ui/select';
import { Filter,Eye } from 'lucide-react';

const levelLabels: Record<string, { label: string; className: string }> = {
  top: { label: '学霸层', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  medium: { label: '勤奋中等层', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  weak: { label: '提升层', className: 'bg-red-50 text-red-700 border-red-200' },
};

export default function TeacherStudents() {
  return <CourseContext view={CourseView}/>;
}

function CourseView({initialCourse}:{initialCourse:string}) {
  const uiText=useUiText();
  const router = useRouter();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [page,setPage]=useState(1);
  const scope=initialCourse?'?course_id='+initialCourse:'';
  const roster=useWorkspaceData<{data:{id:number;real_name:string;username:string;student_level:string}[]}>('/api/teacher/students'+scope);
  const scores=useWorkspaceData<{data:{students:{id:number;avgScore:number;completedAssignments:number}[]}}>('/api/teacher/analytics'+scope);
  const catalogue=useWorkspaceData<{data:{id:number;name:string}[]}>('/api/teacher/courses');
  const error=roster.error || scores.error || catalogue.error;
  const loading=!roster.data || !scores.data || !catalogue.data;
  const progress=new Map(scores.data?.data.students?.map(s=>[s.id,s]));
  const students=(roster.data?.data??[]).map(s=>({...s,avgScore:progress.get(s.id)?.avgScore,
    completedAssignments:progress.get(s.id)?.completedAssignments??0}));
  const keyword=search.trim().toLowerCase();
  const filtered = students.filter(s => {
    if (filter !== 'all' && s.student_level !== filter) return false;
    if (keyword && !(s.real_name+" "+s.username).toLowerCase().includes(keyword)) return false;
    return true;
  });

  const current=Math.min(page,Math.ceil(filtered.length/15)||1);
  return (
    <div className="space-y-4">
      <Toolbar>
        <ChoiceField label={uiText("教学课程")} value={initialCourse || 'all'} onChange={v=>router.replace('/teacher/students'+(v==='all'?'':'?course_id='+v))}
          options={[{value:'all',label:'全部课程'},...(catalogue.data?.data??[]).map(c=>({value:String(c.id),label:c.name}))]}/>
            <SearchField value={search} onChange={e=>{setPage(1);setSearch(e.target.value);}} placeholder={uiText("搜索学生姓名或账号")} />
            <Select value={filter} onValueChange={v=>{setPage(1);setFilter(v);}}>
              <SelectTrigger className="w-[150px]">
                <Filter className="w-4 h-4 mr-2" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all"><UiLabel>全部层级</UiLabel></SelectItem>
                <SelectItem value="top"><UiLabel>学霸层</UiLabel></SelectItem>
                <SelectItem value="medium"><UiLabel>勤奋中等层</UiLabel></SelectItem>
                <SelectItem value="weak"><UiLabel>提升层</UiLabel></SelectItem>
              </SelectContent>
            </Select>
        <Button variant="ghost" onClick={()=>{setSearch('');setFilter('all');setPage(1);}}><UiLabel>重置</UiLabel></Button>
        <Button className="ml-auto" variant="outline" onClick={()=>{void roster.refresh();void scores.refresh();void catalogue.refresh();}}><UiLabel>刷新</UiLabel></Button>
      </Toolbar>
      {error?<p role="alert"><UiLabel>{error}</UiLabel><UiLabel>，请刷新重试</UiLabel></p>:loading ? (
            <div className="flex items-center justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600" />
            </div>
          ) : (
            <div className="rounded-xl border overflow-x-auto bg-card">
              <Table className="w-full min-w-[600px]">
                <TableHeader>
                  <TableRow className="border-b bg-slate-50">
                    <TableHead className="text-left p-3 text-xs font-medium text-slate-500"><UiLabel>学生</UiLabel></TableHead>
                    <TableHead className="text-left p-3 text-xs font-medium text-slate-500"><UiLabel>分层标签</UiLabel></TableHead>
                    <TableHead className="text-left p-3 text-xs font-medium text-slate-500"><UiLabel>平均得分率</UiLabel></TableHead>
                    <TableHead className="text-left p-3 text-xs font-medium text-slate-500"><UiLabel>完成作业</UiLabel></TableHead>
                    <TableHead className="text-left p-3 text-xs font-medium text-slate-500"><UiLabel>操作</UiLabel></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
              {!filtered.length && <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground"><UiLabel>没有匹配的学生</UiLabel></TableCell></TableRow>}
              {filtered.slice((current-1)*15,current*15).map(student=>(
                    <TableRow key={student.id} className="border-b last:border-0 hover:bg-slate-50 transition-colors">
                      <TableCell className="p-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-white text-xs font-bold">
                            {student.real_name?.[0] || '?'}
                          </div>
                          <div>
                            <p className="text-sm font-medium text-slate-800">{student.real_name}</p>
                            <p className="text-xs text-muted-foreground">@{student.username}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="p-3">
                        <Badge className={levelLabels[student.student_level]?.className || 'bg-slate-100'}>
                          <UiLabel>{levelLabels[student.student_level]?.label || '未分层'}</UiLabel>
                        </Badge>
                      </TableCell>
                      <TableCell className="p-3">
                    <span className="tabular-nums">{student.completedAssignments && student.avgScore!=null ? student.avgScore+'%' : '—'}</span>
                      </TableCell>
                      <TableCell className="p-3 text-sm text-slate-600">{student.completedAssignments}<UiLabel>次</UiLabel></TableCell>
                      <TableCell className="p-3">
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-xs border-teal-200 text-teal-700 hover:bg-teal-50"
                          onClick={() => router.push(`/teacher/students/${student.id}`)}
                        >
                          <Eye className="w-3 h-3 mr-1" /> <UiLabel>学情详情</UiLabel>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
      {!loading && !error && <Pager size={15} page={current} total={filtered.length} onChange={setPage}/>}
    </div>
  );
}
