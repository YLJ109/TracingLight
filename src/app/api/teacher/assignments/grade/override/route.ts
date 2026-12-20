import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { gradingTask, assignment } from '@/storage/database/shared/schema';
import { requireAuth } from '@/lib/server-auth';
import { eq } from 'drizzle-orm';
import { htmlToPlainText } from '@/lib/rich-text';
import { applyGradeEdit, currentReviewAnswer, stageGradeEdit } from '@/services/grade-review';
import { canGradeRoster } from '@/lib/teacher-scope';
import { gradeObjectiveQuestion } from '@/lib/objective-grading';
import { gradingReviewRevision } from '@/services/grading-version';

/** 规则引擎可「确定判定」的客观题（选择/判断），其结果非 null，可强制 0 或满分 */
const OBJ_DETERMINISTIC = new Set(['single_choice', 'judgment', 'multiple_choice', 'multi_choice']);

/**
 * 客观题规则判定（全对满分、错了零分，不给部分分）：
 * 仅对确定性客观题生效；填空/主观返回 null（交给原 AI/教师流程）。
 */
function objectiveRuleScore(task: typeof gradingTask.$inferSelect): number | null {
  if (!OBJ_DETERMINISTIC.has(task.question_type)) return null;
  const r = gradeObjectiveQuestion(
    task.question_type,
    task.reference_answer ?? '',
    task.student_answer ?? '',
    Number(task.full_score) || 0
  );
  return r ? r.total_score : null;
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, 'teacher');
    if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });

    const body = await request.json().catch(()=>null);
    if (!body || !Number.isSafeInteger(body.grading_task_id) || body.grading_task_id < 1 ||
        (body.override_comment !== undefined && typeof body.override_comment !== 'string') ||
        (body.expected_revision !== undefined && (typeof body.expected_revision !== 'string' || !/^[a-f0-9]{64}$/.test(body.expected_revision)))) {
      return NextResponse.json({error:'请检查批改记录和评语'}, {status:400});
    }
    const { grading_task_id, override_score, override_comment } = body;

    const db = getDb();

    // 归属校验 + 取批改记录（含 full_score 供分数上限校验）
    const task = (db.select().from(gradingTask)
      .where(eq(gradingTask.id, Number(grading_task_id))).all())[0];
    if (!task) {
      return NextResponse.json({ error: '批改记录不存在' }, { status: 404 });
    }
    const asgn = (db.select({ teacher_id: assignment.teacher_id, published: assignment.grades_published, title: assignment.title })
      .from(assignment).where(eq(assignment.id, task.assignment_id)).all())[0];
    if (!asgn || asgn.teacher_id !== user.userId || !canGradeRoster(user.userId,task.assignment_id,[task.student_id])) {
      return NextResponse.json({ error: '无权修改该成绩' }, { status: 403 });
    }

    if (!currentReviewAnswer(db,task)) return NextResponse.json({error:'批改记录已失效，请刷新后重试'},{status:409});
    if (body.expected_revision && body.expected_revision !== gradingReviewRevision(db, task.assignment_id, task.student_id, task.question_id)) {
      return NextResponse.json({ error: '答卷或评分已变化，请重新生成建议后复核' }, { status: 409 });
    }
    const fullScore = Number(task?.full_score) || 0;

    const data: {teacher_override_score?:number;teacher_override_comment?:string} = {};

    // 确定性客观题（单选/判断/多选）：最终分由规则引擎强制=0或满分，
    // 忽略任何 AI 部分分 / 教师输入的部分分，杜绝「错了还给 1 分/部分分」。
    const ruleScore = objectiveRuleScore(task);
    if (ruleScore !== null) {
      data.teacher_override_score = ruleScore;
    } else if (override_score !== undefined && override_score !== null && override_score !== '') {
      if (typeof override_score !== 'number' &&
          !(typeof override_score === 'string' && /^\d+(?:\.\d+)?$/.test(override_score))) {
        return NextResponse.json({error:'分值必须是合法数字'}, {status:400});
      }
      const score = Number(override_score);
      // 服务端分数校验：必须是有限数字且在 [0, full_score] 区间
      if (!Number.isFinite(score)) {
        return NextResponse.json({ error: '分值必须是合法数字' }, { status: 400 });
      }
      if (score < 0 || score > fullScore) {
        return NextResponse.json({ error: `分值需在 0 ~ ${fullScore} 之间` }, { status: 400 });
      }
      data.teacher_override_score = score;
    }
    const safeComment = override_comment ? htmlToPlainText(override_comment).trim().slice(0,1000) : '';
    if (override_comment !== undefined) data.teacher_override_comment = safeComment;
    if (!Object.keys(data).length) return NextResponse.json({error:'无修改内容'},{status:400});
    const scoreChanged = data.teacher_override_score !== undefined && data.teacher_override_score !== task.teacher_override_score;
    const commentChanged = data.teacher_override_comment !== undefined && safeComment !== (task.teacher_override_comment ?? '');
    if (!asgn.published && !scoreChanged && !commentChanged) return NextResponse.json({success:true});

    const pendingPublication=db.transaction(tx=>{
      if (asgn.published) return stageGradeEdit(tx,task,user.userId,data);
      applyGradeEdit(tx,task,user.userId,data);
      return false;
    });
    saveDb();
    return NextResponse.json({ success: true, pending_publication: pendingPublication });
  } catch (e) {
    console.error('Grade override error:', e instanceof Error ? e.name : 'UnknownError');
    return NextResponse.json({ error: '修改失败' }, { status: 500 });
  }
}
