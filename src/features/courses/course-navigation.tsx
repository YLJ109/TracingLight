import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { ArrowLeft, ChevronDown, LibraryBig, MessagesSquare, Network, Plus, Users } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent,DialogTitle,DialogTrigger,DialogDescription } from '@/components/ui/dialog';
import { CourseTimetable } from './course-timetable';

export function CourseNavigation({courseId,title}:{courseId:number;title:string}) {
  const uiText=useUiText();
  const scope='?course_id='+courseId;
  const params=useSearchParams();
  const back=new URLSearchParams();
  for(const key of ['q','term','pending','page']) {
    const value=params.get(key);
    if(value) back.set(key,value);
  }
  const directory='/teacher/courses'+(back.size?'?'+back:'')+'#course-'+courseId;
  return <header className="space-y-2">
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      <Button size="icon" className="max-sm:size-11" variant="outline" asChild>
        <Link href={directory} aria-label={uiText("返回我的课程")}><ArrowLeft/></Link>
      </Button>
      <h1 className="mr-auto line-clamp-2 min-w-0 break-all text-lg font-semibold md:text-xl" title={title}><UiLabel>{title}</UiLabel></h1>
      <CourseTimetable courseId={courseId}/>
      <Dialog>
        <DialogTrigger asChild><Button className="max-sm:h-11" variant="outline"><UiLabel>更多</UiLabel><ChevronDown/></Button></DialogTrigger>
        <DialogContent className="sm:max-w-sm">
          <DialogTitle><UiLabel>课程操作</UiLabel></DialogTitle>
          <DialogDescription className="break-all"><UiLabel>{title}</UiLabel></DialogDescription>
          <div className="grid gap-2 [&_a]:h-11">
            <Button asChild><Link href={'/teacher/assignments/new'+scope}><Plus/><UiLabel>布置作业</UiLabel></Link></Button>
            <Button variant="outline" asChild><Link href={'/teacher/assignments/lab-report'+scope}><Plus/><UiLabel>发布实验报告</UiLabel></Link></Button>
            <Button variant="outline" asChild><Link href={'/teacher/students'+scope}><Users/><UiLabel>学生</UiLabel></Link></Button>
            <Button variant="outline" asChild><Link href={'/teacher/questions/bank'+scope}><LibraryBig/><UiLabel>题库</UiLabel></Link></Button>
            <Button variant="outline" asChild><Link href={'/teacher/courses/'+courseId+'/graph'}><Network/><UiLabel>课程图谱</UiLabel></Link></Button>
            <Button variant="outline" asChild><Link href={'/teacher/discussion'+scope}><MessagesSquare/><UiLabel>课程讨论</UiLabel></Link></Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
    <nav aria-label={uiText("本课资源")} className="grid grid-cols-5 gap-1 rounded-xl border bg-card p-1 text-sm sm:flex [&>*]:flex [&>*]:min-h-11 [&>*]:items-center [&>*]:justify-center [&>*]:rounded-lg sm:[&>*]:min-h-9 sm:[&>*]:px-5">
      <span aria-current="page" className="bg-primary/10 font-semibold text-primary"><UiLabel>课堂</UiLabel></span>
      <Link className="hover:bg-muted" href={'/teacher/assignments'+scope}><UiLabel>作业</UiLabel></Link>
      <Link className="hover:bg-muted" href={'/teacher/assignments'+scope+'&lab=1'}><UiLabel>实验报告</UiLabel></Link>
      <Link className="hover:bg-muted" href={'/teacher/materials'+scope} aria-label={uiText("学习材料")}><UiLabel>资料</UiLabel></Link>
      <Link className="hover:bg-muted" href={'/teacher/analytics'+scope} aria-label={uiText("学情看板")}><UiLabel>学情</UiLabel></Link>
    </nav>
  </header>;
}
