import { and, eq, like, inArray, ne, sql } from 'drizzle-orm';
import { attachmentReferenceMatches, assignmentAttachmentOwner } from '@/lib/assignment-attachments';
import { canGradeRoster } from '@/lib/teacher-scope';
import { studentCourseIds } from '@/lib/course-access';
import { getDb } from '@/storage/database/db';
import { answer, assignment, question } from '@/storage/database/shared/schema';

/**
 * 附件访问权限：下载与在线预览共用同一套归属校验，避免两条路径权限漂移。
 *
 * - 学生：仅可访问自己上传的附件（文件名前缀即 userId）。
 * - 教师：仅当该附件出现在「本人授课作业 + 学生已提交 + attachment 题」的答案中，
 *   且该学生在本教师可批改名单内时放行。
 *
 * 返回 viewer 是否有权访问 file 对应的附件；file 非法（owner 解析失败）时返回 false。
 */
export function canAccessAttachment(viewer: { role: string; userId: number }, file: string): boolean {
  const owner = assignmentAttachmentOwner(file);
  if (!owner) return false;

  if (viewer.role === 'student') {
    if (owner === viewer.userId) return true;
    const references = getDb().select({ options: question.options }).from(assignment)
      .innerJoin(question, and(eq(question.course_id, assignment.course_id), sql`exists (
        select 1 from json_each(case when json_valid(${assignment.question_ids}) then ${assignment.question_ids} else '[]' end) ids
        where ids.value = ${question.id}
      )`))
      .where(and(eq(assignment.teacher_id,owner),ne(assignment.status,'draft'),
        eq(question.question_type,'attachment'), inArray(assignment.course_id,studentCourseIds(viewer.userId)),
        like(question.options, '%'+file+'%'))).all();
    return references.some(({options})=>{
      const files=(options as {templateFiles?:{path?:string}[]}|null)?.templateFiles;
      return Array.isArray(files)&&files.some(f=>f?.path==='api/assignment-attachments/'+file);
    });
  }

  if (viewer.role === 'teacher') {
    if (owner === viewer.userId) return true;
    const submitted = getDb().select({ answer: answer.student_answer, assignmentId: assignment.id })
      .from(answer)
      .innerJoin(assignment, eq(answer.assignment_id, assignment.id))
      .innerJoin(question, eq(answer.question_id, question.id))
      .where(and(
        eq(answer.student_id, owner),
        eq(answer.is_submitted, true),
        eq(assignment.teacher_id, viewer.userId),
        eq(question.question_type, 'attachment'),
        like(answer.student_answer, '%' + file + '%'),
      ))
      .all();
    return submitted.some((row) =>
      attachmentReferenceMatches(row.answer, file) && canGradeRoster(viewer.userId, row.assignmentId, [owner]));
  }

  return false;
}
