import type { courseCatalog } from '@/services/student-course-catalog';

export type StudentCourse = ReturnType<typeof courseCatalog>[number];
export type CourseDetail = NonNullable<StudentCourse['detail']>;
export type Material = CourseDetail['materials'][number];
