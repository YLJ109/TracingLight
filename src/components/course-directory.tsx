'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { ConfirmAction } from '@/features/admin/confirm-action';
import { EnrollmentEditor } from '@/features/admin/enrollment-editor';
import { SemesterEditor } from '@/features/admin/semester-editor';
import type { Semester } from '@/services/semesters';
import { useState } from 'react';
import { Ellipsis } from 'lucide-react';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { AsyncState } from './ui/async-state';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './ui/dialog';
import { Input } from './ui/input';
import { PageFrame, ChoiceField, SearchField, Toolbar, Pager } from './ui/workspace';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from './ui/table';

const states={pending:'待审核',published:'已上架',offline:'已下架',archived:'已归档'};
interface Option {id:number;name:string}
interface Course {
  state:keyof typeof states;
  students?:number;
  tasks?:number;
  id: number;
  name: string;
  semester: string | null;
  description?: string;
  teacher?: string;
  className?: string;
}

export function CourseDirectory() {
  const uiText=useUiText();
  const [more,setMore]=useState<Course>();
  const [editing,setEditing]=useState<Course|'new'>();
  const [teacher,setTeacher]=useState('');
  const [group,setGroup]=useState('');
  const [managing,setManaging]=useState(false);
  const { data, error, refresh, busy, submit } = useWorkspaceData<{
    teachers?:Option[];classes?:Option[];semesters?:Semester[];data:{courses:Course[]};
  }>('/api/admin/overview?view=courses');
  const [roster,setRoster]=useState<Course>();
  const [term,setTerm]=useState('all');
  const [filter,setFilter]=useState('all');
  const [change,setChange]=useState<{course:Course;state:keyof typeof states;label:string}>();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  if (error) return <AsyncState state="error" error={uiText(error)} onRetry={refresh} />;
  if (!data) return <AsyncState state="loading" />;
  const courses = data.data.courses;
  const semesters=data.semesters??[];
  const active=semesters.find(s=>s.current);
  const history=courses.map(c=>c.semester).filter((t):t is string=>Boolean(t)).sort().reverse();
  const terms = [...new Set([...semesters.map(s=>s.code),...history])];
  const rows = courses.filter(c => (term==='all'||(term==='none'?!c.semester:'term_'+c.semester===term)) && (filter==='all'||filter===c.state) && [c.name, c.semester, c.description, c.teacher, c.className]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const current = Math.min(page, Math.ceil(rows.length / 15) || 1);

  function transition(c:Course,state:keyof typeof states) {
    setMore(undefined);
    const label=state==='published'?'审核并上架':state==='offline'?'下架':'归档';
    setChange({course:c,state,label});
  }
  const options=(rows:Option[]=[])=>rows.map(r=>({value:String(r.id),label:r.name+' · '+r.id}));
  return <PageFrame>
    <Toolbar className="max-md:grid max-md:grid-cols-2 max-md:[&_button]:h-11">
      <SearchField className="w-full max-md:col-span-2 max-md:[&_input]:h-11 md:w-64" placeholder={uiText("搜索课程、教师、班级或学期")}
        value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} />
      <ChoiceField className="max-md:w-full max-md:min-w-0" label={uiText("按学期筛选")} value={term} onChange={v=>{setTerm(v);setPage(1);}}
        options={[{label:'全部学期',value:'all'},...terms.map(t=>({label:t,value:'term_'+t})),{label:'未设置学期',value:'none'}]}/>
      <ChoiceField className="max-md:w-full max-md:min-w-0" label={uiText("课程状态")} value={filter} onChange={v=>{setFilter(v);setPage(1);}}
        options={[{label:'全部状态',value:'all'},...Object.entries(states).map(([value,label])=>({value,label}))]}/>
      <Button variant="outline" onClick={refresh}><UiLabel>刷新</UiLabel></Button>
      {(query||filter!=='all'||term!=='all') && <Button variant="ghost" onClick={()=>{setQuery('');setFilter('all');setTerm('all');setPage(1);}}><UiLabel>重置</UiLabel></Button>}
      <div className="ml-auto flex flex-wrap gap-2 max-md:contents">
        <Button variant="outline" onClick={()=>setManaging(true)}><UiLabel>学期管理</UiLabel></Button>
        <Button onClick={()=>{setTeacher('');setGroup('');setEditing('new');}}><UiLabel>新增课程</UiLabel></Button>
      </div>
    </Toolbar>
    {managing && <SemesterEditor rows={semesters} close={()=>setManaging(false)} refresh={refresh}/>}
    {more && <Dialog open onOpenChange={open=>{if(!open)setMore(undefined);}}>
      <DialogContent className="sm:max-w-sm">
        <DialogTitle className="break-all pr-8">{more.name}</DialogTitle>
        <DialogDescription>{more.className} · {more.teacher} · {states[more.state]}</DialogDescription>
        <div className="grid gap-2">
          {more.state==='published'&&<Button className="h-11" variant="outline" onClick={()=>transition(more,'offline')}><UiLabel>下架</UiLabel></Button>}
          <Button className="h-11" variant="outline" onClick={()=>transition(more,'archived')}><UiLabel>归档</UiLabel></Button>
        </div>
      </DialogContent>
    </Dialog>}
    {roster && <EnrollmentEditor course={roster} close={()=>setRoster(undefined)}
      saved={()=>{setRoster(undefined);void refresh();}}/>}
    {change && <ConfirmAction title={uiText(change.label+'课程')} action={'确认'+change.label} busy={busy}
      onClose={()=>setChange(undefined)} onConfirm={()=>void submit({
        action:'transition',state:change.state,id:change.course.id,previous:change.course.state,
      },'课程状态已更新',()=>setChange(undefined))}>
      「{change.course.name}<UiLabel>」涉及</UiLabel> {change.course.students} <UiLabel>名学生、</UiLabel>{change.course.tasks} <UiLabel>份作业。</UiLabel>
      <UiLabel>{change.state==='published'?'上架后，授课班级可在目录中查看课程。':'课程将从目录隐藏，已发布任务与历史成绩保留。'}</UiLabel>
    </ConfirmAction>}
    <Dialog open={!!editing} onOpenChange={v=>{if(!busy&&!v)setEditing(undefined);}}>
      {editing && <DialogContent>
        <DialogTitle><UiLabel>{editing==='new'?'新增课程':'编辑课程'}</UiLabel></DialogTitle>
        <form className="space-y-3" onSubmit={e=>{
          e.preventDefault();
          const values=Object.fromEntries(new FormData(e.currentTarget));
          void submit(editing==='new'?{...values,action:'create',teacherId:Number(teacher),classId:Number(group)}:
            {...values,action:'edit',id:editing.id},'课程已保存',()=>{
              if (editing==='new') {setFilter('pending');setTerm('all');setQuery('');setPage(1);}
              setEditing(undefined);
            });
        }}>
          <label className="block space-y-1 text-sm"><UiLabel>课程名称</UiLabel><Input aria-label={uiText("课程名称")} placeholder={uiText("课程名称")} name="name" required maxLength={100} defaultValue={editing==='new'?'':editing.name}/></label>
          <label className="block space-y-1 text-sm"><UiLabel>学期</UiLabel><Input aria-label={uiText("学期")} placeholder={uiText("如 2026-2027-1")} list="known-semesters" name="semester" maxLength={40} defaultValue={editing==='new'?active?.code??'':editing.semester??''}/></label>
          <datalist id="known-semesters">{terms.map(t=><option key={t} value={t}/>)}</datalist>
          <label className="block space-y-1 text-sm"><UiLabel>课程简介</UiLabel><Input aria-label={uiText("课程简介")} placeholder={uiText("课程简介")} name="description" maxLength={1000} defaultValue={editing==='new'?'':editing.description??''}/></label>
          {editing==='new' && <>
            <ChoiceField className="w-full" label={uiText("授课教师")} value={teacher} onChange={setTeacher} options={options(data.teachers)}/>
            <ChoiceField className="w-full" label={uiText("授课班级")} value={group} onChange={setGroup} options={options(data.classes)}/>
          </>}
          <Button type="submit" disabled={busy||editing==='new'&&(!teacher||!group)}><UiLabel>{editing==='new'?'保存待审核课程':'保存'}</UiLabel></Button>
        </form>
      </DialogContent>}
    </Dialog>
    {!rows.length ? <AsyncState state="empty" emptyTitle={courses.length ? '没有匹配的课程' : '暂无课程'} /> :
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table stackOnMobile className="md:table-fixed md:[&_td]:px-2 md:[&_th]:px-2 lg:[&_td]:px-3 lg:[&_th]:px-3">
          <TableHeader><TableRow>
            <TableHead><UiLabel>课程名称</UiLabel></TableHead><TableHead className="w-[14%]"><UiLabel>班级</UiLabel></TableHead>
            <TableHead className="w-[13%]"><UiLabel>授课教师</UiLabel></TableHead><TableHead className="w-24 text-center lg:w-28"><UiLabel>学生 / 作业</UiLabel></TableHead>
            <TableHead className="w-20"><UiLabel>状态</UiLabel></TableHead><TableHead className="w-64 text-right"><UiLabel>操作</UiLabel></TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.slice((current - 1) * 15, current * 15).map(c =>
            <TableRow key={c.id} className="max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center">
              <TableCell className="min-w-0 whitespace-normal break-all">
                <p className="font-semibold">{c.name}</p>
                <p className="mt-1 text-xs text-muted-foreground"><UiLabel>{c.semester || '未设置学期'}</UiLabel></p>
                {c.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground max-md:hidden">{c.description}</p>}
              </TableCell>
              <TableCell className="break-all max-md:col-span-2 max-md:text-[13px]"><UiLabel>{c.className||'未分班'}</UiLabel></TableCell>
              <TableCell className="break-all max-md:text-[13px] max-md:text-muted-foreground"><UiLabel>{c.teacher||'未指定教师'}</UiLabel></TableCell>
              <TableCell className="text-center max-md:text-[13px] max-md:text-muted-foreground">
                <span className="md:hidden"><UiLabel>学生 / 作业</UiLabel> </span>{c.students} / {c.tasks}
              </TableCell>
              <TableCell className="max-md:col-start-2 max-md:row-start-1 max-md:text-right">
                <span className={'inline-flex rounded-md px-2 py-1 text-xs font-medium '+
                  (c.state==='published'?'bg-primary/10 text-primary':c.state==='pending'?'bg-amber-500/10 text-amber-700 dark:text-amber-300':'bg-muted text-muted-foreground')}>
                  {states[c.state]}
                </span>
              </TableCell>
              <TableCell className="max-md:col-span-2">
                <div className="flex flex-wrap items-center justify-end gap-1 max-md:border-t max-md:pt-2 max-md:[&>button]:h-11 max-md:[&>button]:px-2">
                  <Button size="sm" variant="outline" disabled={busy} onClick={()=>setRoster(c)}><UiLabel>选课名单</UiLabel></Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={()=>setEditing(c)}><UiLabel>编辑</UiLabel></Button>
                  {c.state!=='published'&&<Button size="sm" disabled={busy} onClick={()=>transition(c,'published')}><UiLabel>审核上架</UiLabel></Button>}
                  {c.state!=='archived'&&<Button size="icon-sm" variant="ghost" className="max-md:w-11" disabled={busy}
                    aria-label={uiText("更多操作")} title={uiText("更多操作")} onClick={()=>setMore(c)}><Ellipsis/></Button>}
                </div>
              </TableCell>
            </TableRow>)}</TableBody>
        </Table>
      </div>}
    <Pager page={current} size={15} total={rows.length} onChange={setPage} />
  </PageFrame>;
}
