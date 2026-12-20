import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { hasPendingRelease } from '@/lib/visible-errors';
import { assignment, course, answer, reviewRecord } from '@/storage/database/shared/schema';
import { applyGradeEdit, currentReviewAnswer, pendingGradeEdits } from '@/services/grade-review';
import { canGradeRoster } from '@/lib/teacher-scope';
import { rosterStats } from '@/services/assignment-roster';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq, and } from 'drizzle-orm';
import { writeAudit } from '@/lib/audit';

function getOwnedAssignment(userId: number, assignmentId: number) {
  if (!Number.isSafeInteger(assignmentId) || assignmentId < 1) return;
  return getDb().select({ work: assignment }).from(assignment)
    .innerJoin(course, eq(course.id, assignment.course_id))
    .where(and(eq(assignment.id, assignmentId), eq(assignment.teacher_id, userId),
      eq(course.teacher_id, userId))).get()?.work;
}

// GET /api/teacher/assignments/[id]/publish-grades - 查询该作业成绩是否已发布
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user, status } = await requireAuthWithStatus(request, 'teacher');
    if (!user) return NextResponse.json({ error: status === 401 ? '未登录' : '无权限' }, { status });
    const { id } = await params;
    const row = getOwnedAssignment(user.userId, Number(id));
    if (!row) return NextResponse.json({ error: '作业不存在或无权限' }, { status: 404 });
    return NextResponse.json({ success: true, grades_published: !!row.grades_published &&
      !hasPendingRelease(row.id) && !pendingGradeEdits(getDb(),row.id).length });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Get publish-grades error:', e);
    return NextResponse.json({ error: '查询失败' }, { status: 500 });
  }
}

// POST /api/teacher/assignments/[id]/publish-grades - 一键发布成绩（发布后学生可见批改结果）
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user, status } = await requireAuthWithStatus(request, 'teacher');
    if (!user) return NextResponse.json({ error: status === 401 ? '未登录' : '无权限' }, { status });
    const { id } = await params;
    const assignmentId = Number(id);

    // 归属校验：仅作业创建教师可发布
    const row = getOwnedAssignment(user.userId, assignmentId);
    if (!row) return NextResponse.json({ error: '作业不存在或无权限' }, { status: 404 });

    if (row.grades_published && !hasPendingRelease(assignmentId) && !pendingGradeEdits(getDb(),assignmentId).length) {
      return NextResponse.json({ success: true, grades_published: true });
    }
    const students = rosterStats(user.userId, row.course_id, assignmentId, (row.question_ids as number[]) || []);
    const unfinished = students.filter(student => student.status === 'submitted').length;
    if (unfinished) {
      return NextResponse.json({ error: '仍有提交未完成批改，请复核后再公布', unfinished }, { status: 409 });
    }
    if (!students.some(student => student.status === 'completed')) {
      return NextResponse.json({ error: '暂无已完整批改的作业' }, { status: 400 });
    }

    getDb().transaction(tx=>{
      const applied=new Set<number>();
      for (const {record,task} of pendingGradeEdits(tx,assignmentId)) {
        if (applied.has(task.id) || !currentReviewAnswer(tx,task) ||
            !canGradeRoster(user.userId,assignmentId,[task.student_id])) {
          tx.update(reviewRecord).set({action:'revision_superseded'}).where(eq(reviewRecord.id,record.id)).run();
          continue;
        }
        applyGradeEdit(tx,task,user.userId,{
          teacher_override_score:record.final_score??undefined,
          teacher_override_comment:record.comment??undefined,
        },row.grades_published?row.title:undefined);
        applied.add(task.id);
        tx.update(reviewRecord).set({action:'revision_published'}).where(eq(reviewRecord.id,record.id)).run();
      }
      tx.update(assignment).set({ grades_published: true }).where(eq(assignment.id, assignmentId)).run();
      tx.update(answer).set({release_pending:false}).where(and(eq(answer.assignment_id,assignmentId),eq(answer.release_pending,true))).run();
    });
    await writeAudit({
      operatorId: user.userId,
      operatorName: user.username,
      action: 'assignment_grades_published',
      targetType: 'assignment',
      targetId: assignmentId,
      detail: '公布作业成绩 ' + row.title.slice(0, 50),
    });
    saveDb();
    return NextResponse.json({ success: true, grades_published: true });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === 'number') return e as NextResponse;
    console.error('Publish grades error:', e);
    return NextResponse.json({ error: '发布成绩失败' }, { status: 500 });
  }
}
