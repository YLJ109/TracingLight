'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import Link from 'next/link';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { AsyncState } from '@/components/ui/async-state';
import { CourseCatalog } from '@/features/courses/course-catalog';
import { CourseSpace } from '@/features/courses/course-space';
import type { StudentCourse } from '@/features/courses/types';
import { useWorkspaceData } from '@/hooks/use-workspace-data';

export default function StudentCourses() {
  return <Suspense fallback={<AsyncState state="loading"/>}><Courses/></Suspense>;
}

function Courses() {
  const params=useSearchParams();
  const selected=params.get('course_id');
  return <CourseView key={selected===null?'list':'item-'+selected} selected={selected}/>;
}

function CourseView({selected}:{selected:string|null}) {
  const uiText=useUiText();
  const params=useSearchParams();
  const url='/api/student/courses?view=catalog'+(selected===null?'':'&course_id='+encodeURIComponent(selected));
  const {data,error,refresh}=useWorkspaceData<{data:StudentCourse[]}>(url,60000);
  const back=new URLSearchParams(params);
  back.delete('course_id');
  back.delete('tab');
  const link='/student/courses'+(back.size?'?'+back:'');
  if (error) return <div className="space-y-4">
    {selected!==null && <Link href={link} className="inline-flex items-center gap-2 text-sm text-primary"><ArrowLeft size={16}/><UiLabel>返回我的课程</UiLabel></Link>}
    <AsyncState state="error" error={uiText(error)} onRetry={refresh}/>
  </div>;
  if (!data) return <AsyncState state="loading"/>;
  if (selected!==null) {
    const current=data.data[0];
    if (current?.id!==Number(selected)||!current.detail) return <Link href={link}><UiLabel>课程不可用，返回我的课程</UiLabel></Link>;
    return <CourseSpace course={current} detail={current.detail} back={link}/>;
  }
  return data.data.length ? <CourseCatalog courses={data.data}/> :
    <AsyncState state="empty" emptyTitle="暂无可学习的课程" emptyDescription="请联系老师确认课程是否已上架，以及你是否在选课名单中。"/>;
}
