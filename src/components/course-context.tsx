'use client';

import { Suspense, type ComponentType } from 'react';
import { useSearchParams } from 'next/navigation';
import { AsyncState } from './ui/async-state';

type View = { view: ComponentType<{ initialCourse:string }> };

function SelectedCourse({view:Page}:View) {
  const raw=useSearchParams().get('course_id')??'';
  const initialCourse=/^[1-9]\d*$/.test(raw)?raw:'';
  return <Page key={initialCourse} initialCourse={initialCourse}/>;
}

export function CourseContext({view}:View) {
  return <Suspense fallback={<AsyncState state="loading"/>}><SelectedCourse view={view}/></Suspense>;
}
