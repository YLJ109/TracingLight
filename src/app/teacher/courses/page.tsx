import { Suspense } from 'react';
import { AsyncState } from '@/components/ui/async-state';
import { TeacherCourses } from '@/features/courses/teacher-courses';

export default function CoursesPage() {
  return <Suspense fallback={<AsyncState state="loading"/>}><TeacherCourses/></Suspense>;
}
