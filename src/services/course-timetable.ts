import { and, eq, inArray } from 'drizzle-orm';
import { classSchedule, course } from '@/storage/database/shared/schema';
import { getDb } from '@/storage/database/db';
import { studentCourseIds } from '@/lib/course-access';
import { listSemesters } from '@/services/semesters';

export function scheduleRows(student:number|undefined,courseId?:number) {
  const db=getDb();
  const rows=db.select({slot:classSchedule,courseName:course.name,semester:course.semester})
    .from(classSchedule).innerJoin(course,and(eq(course.id,classSchedule.course_id),eq(course.class_id,classSchedule.class_id)))
    .where(and(eq(classSchedule.is_active,true),courseId===undefined?undefined:eq(course.id,courseId),
      student===undefined?undefined:inArray(course.id,studentCourseIds(student))))
    .orderBy(classSchedule.day_of_week,classSchedule.start_time,classSchedule.id).all();
  const terms=new Map(listSemesters().map(term=>[term.code,term]));
  return rows.map(({slot,courseName,semester})=>{
    const term=semester?terms.get(semester):undefined;
    return {...slot,courseName,semesterStart:term?.start,semesterEnd:term?.end};
  });
}
