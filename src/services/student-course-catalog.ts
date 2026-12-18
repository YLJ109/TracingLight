import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm';
import { getDb } from '@/storage/database/db';
import { classInfo, course, courseListing, learningBehaviorLog as log, learningMaterial as file, user } from '@/storage/database/shared/schema';
import { studentCourseIds } from '@/lib/course-access';
import { workState, compareWork } from '@/features/assignments/work-state';
import { studentExams, studentWork } from './student-coursework';

export function courseCatalog(studentId:number, selected:number|null, now:number) {
  const db=getDb();
  const courses=db.select({id:course.id,name:course.name,semester:course.semester,teacher:user.real_name,className:classInfo.name})
    .from(course).leftJoin(courseListing,eq(courseListing.course_id,course.id))
    .leftJoin(user,eq(course.teacher_id,user.id)).leftJoin(classInfo,eq(course.class_id,classInfo.id))
    .where(and(inArray(course.id,studentCourseIds(studentId)),
      or(isNull(courseListing.state),eq(courseListing.state,'published')),
      selected===null ? undefined : eq(course.id,selected))).orderBy(asc(course.id)).all();
  if (!courses.length) return [];
  const files=db.select({
    id:file.id,courseId:file.course_id,title:file.title,chapter:file.chapter,type:file.type,
    required:file.is_required,minutes:file.duration_minutes,done:log.is_completed,
    progress:log.progress,last:log.last_watched_at,
  }).from(file).leftJoin(log,and(eq(file.id,log.material_id),eq(log.student_id,studentId)))
    .where(inArray(file.course_id,courses.map(c=>c.id))).orderBy(asc(file.id)).all();
  const work=studentWork(studentId,now).map(a=>({a,state:workState(a,now)})).sort(compareWork);
  const exams=studentExams(studentId,now).map(({id,course_id,title,start_at,duration,state})=>
    ({id,course_id,title,start_at,duration,state})).sort((a,b)=>Date.parse(a.start_at)-Date.parse(b.start_at));
  return courses.map(c=>{
    const materials=files.filter(item=>item.courseId===c.id);
    const assignments=work.filter(item=>item.a.course_id===c.id);
    const papers=exams.filter(item=>item.course_id===c.id);
    const due=assignments.filter(item=>item.state==='pending'||item.state==='returned');
    const open=papers.filter(item=>item.state==='in_progress'||item.state==='open');
    return {...c,total:materials.length,completed:materials.filter(m=>m.done).length,
      started:materials.some(m=>m.done||m.progress), pending:due.length+open.length,
      detail:selected===null ? undefined : {materials,assignments,papers},
    };
  });
}
