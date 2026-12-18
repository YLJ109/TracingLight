import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '@/storage/database/db';
import { answer, assignment, gradingTask, user, course } from '@/storage/database/shared/schema';
import { directory } from '@/services/course-directory';
import { teachingInbox } from '@/services/teaching-inbox';
import { selectedCourseMember } from '@/lib/course-access';

// The card view needs counts only. Keep the lightweight course picker unchanged.
export function teacherDirectory(teacherId:number) {
  const db=getDb();
  const rows=directory(teacherId).filter(c=>c.state==='published');
  const courseIds=rows.map(c=>c.id);
  const works=db.select({id:assignment.id,title:assignment.title,course_id:assignment.course_id,
    question_ids:assignment.question_ids,grades_published:assignment.grades_published,review_mode:assignment.review_mode})
    .from(assignment).where(and(eq(assignment.teacher_id,teacherId),inArray(assignment.course_id,courseIds),
      inArray(assignment.status,['published','closed']))).all();
  const pending=new Map<number,number>();
  if(works.length) {
    const courses=db.select({id:course.id,name:course.name,class_id:course.class_id}).from(course)
      .where(inArray(course.id,courseIds)).all();
    const members=db.select({id:user.id,class_id:user.class_id,real_name:user.real_name,
      student_level:user.student_level,courseId:course.id}).from(user).innerJoin(course,eq(user.class_id,course.class_id))
      .where(and(eq(user.role,'student'),eq(user.is_active,true),inArray(course.id,courseIds),selectedCourseMember())).all();
    const rosters=new Map(courseIds.map(id=>[id,new Set<number>()]));
    for(const m of members) rosters.get(m.courseId)?.add(m.id);
    const students=[...new Map(members.map(m=>[m.id,m])).values()];
    const workCourses=new Map(works.map(w=>[w.id,w.course_id]));
    const ids=[...workCourses.keys()];
    const submissions=db.select({id:answer.id,assignment_id:answer.assignment_id,student_id:answer.student_id,
      question_id:answer.question_id,is_submitted:answer.is_submitted,release_pending:answer.release_pending,returned:answer.returned}).from(answer)
      .where(and(inArray(answer.assignment_id,ids),eq(answer.is_submitted,true),eq(answer.returned,false))).all();
    const grades=db.select({id:gradingTask.id,assignment_id:gradingTask.assignment_id,student_id:gradingTask.student_id,
      question_id:gradingTask.question_id,answer_id:gradingTask.answer_id,completed_at:gradingTask.completed_at,
      total_score:gradingTask.total_score,teacher_override_score:gradingTask.teacher_override_score,full_score:gradingTask.full_score})
      .from(gradingTask).where(and(inArray(gradingTask.assignment_id,ids),eq(gradingTask.status,'completed'))).all();
    for(const task of teachingInbox(works,courses,students,submissions,grades,rosters)) {
      const id=workCourses.get(task.id);
      if(id && task.action==='grade') pending.set(id,(pending.get(id)??0)+task.count);
    }
  }
  return rows.map(({id,name,semester,className,students,description})=>({
    id,name,semester,className,students,description,pending:pending.get(id)??0,
  }));
}
