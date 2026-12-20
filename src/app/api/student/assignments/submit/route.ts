import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { answer, assignment, gradingTask, question, answerMonitor } from '@/storage/database/shared/schema';
import { eq, and, inArray } from 'drizzle-orm';
import { canAccessCourse } from '@/lib/course-access';
import { isObjectiveType } from '@/lib/objective-grading';
import { htmlToPlainText } from '@/lib/rich-text';
import { enqueueGrading, gradingChanged } from '@/modules/jobs/grading-jobs';
import { submissionSimilarity, assessSuspicious } from '@/services/plagiarism/checker';
import { writeAudit } from '@/lib/audit';
import { existsSync } from 'node:fs';
import { assignmentAttachmentFile, assignmentAttachmentOwner, attachmentPathPrefix } from '@/lib/assignment-attachments';

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request, 'student');
    if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();
    const body = await request.json().catch(() => null);
    if (!body || !Number.isSafeInteger(body.assignment_id) || !Array.isArray(body.answers) ||
        body.answers.some((a: { question_id?: unknown; student_answer?: unknown }) =>
          !Number.isSafeInteger(a?.question_id) || typeof a?.student_answer !== 'string')) {
      return NextResponse.json({ error: '作答格式无效' }, { status: 400 });
    }
    const { assignment_id, answers, monitor } = body as {
      assignment_id: number;
      answers: Array<{ question_id: number; student_answer: string }>;
      monitor?: Partial<{
        copy_count: number;
        paste_count: number;
        blur_count: number;
        blur_seconds: number;
        time_spent_seconds: number;
        start_at: string;
        paste_records: Array<{ questionId: number; preview: string; at: string }>;
      }>;
    };
    // 草稿保存标志：save_only / is_draft 任一为真即「保存草稿」，不置为已提交、不触发批改
    const saveOnly = !!(body.save_only || body.is_draft);

    if (!assignment_id || !answers?.length) {
      return NextResponse.json({ error: '缺少必要参数' }, { status: 400 });
    }

    // 数据归属强制绑定当前登录用户，杜绝替他人提交（IDOR）
    const studentId = user.userId;

    // 归属 + 完整作业信息（用于状态/时间窗/重交规则校验）
    const asgn = (db.select()
      .from(assignment)
      .where(eq(assignment.id, Number(assignment_id)))
      .limit(1)
      .all())[0];
    if (!asgn || asgn.status === 'draft') return NextResponse.json({ error: '作业不存在' }, { status: 404 });
    // 越权防护：仅本班课程作业可提交
    if (!(await canAccessCourse(user, asgn.course_id))) return NextResponse.json({ error: '无权参与该作业' }, { status: 403 });
    const validQuestionIds = (asgn.question_ids || []) as number[];
    const uniqueIds = new Set(answers.map(a => a.question_id));
    if (uniqueIds.size !== answers.length || (!saveOnly && uniqueIds.size !== validQuestionIds.length)) {
      return NextResponse.json({ error: '题目重复或不完整，请刷新作业后重试' }, { status: 400 });
    }
    const invalidQids = answers.map((a) => a.question_id).filter((qid) => !validQuestionIds.includes(Number(qid)));
    if (invalidQids.length > 0) {
      return NextResponse.json({ error: '提交了不属于该作业的题目' }, { status: 400 });
    }

    const now = new Date().toISOString();

    // 已存在的作答：草稿存字段 + 正式提交的状态/重交规则校验
    const existingAnswers = db.select().from(answer)
      .where(and(
        eq(answer.assignment_id, assignment_id),
        eq(answer.student_id, studentId)
      ))
      .all();
    const existingMap = new Map(existingAnswers.map((a) => [a.question_id, a]));
    const isCurrentlySubmitted = existingAnswers.length > 0 && existingAnswers.every((a) => a.is_submitted);
    const isReturned = existingAnswers.some((a) => a.returned);

    // 成绩已公布 → 已提交学生的作答视为只读，禁止再提交/保存修改（教师退回重做除外）。
    if (Number(asgn.grades_published) === 1 && isCurrentlySubmitted && !isReturned) {
      return NextResponse.json({ error: '该作业成绩已公布，已提交的作答仅可查看，无法修改' }, { status: 403 });
    }

    if (saveOnly && existingAnswers.some(a => a.is_submitted && !a.returned)) {
      return NextResponse.json({ error: '已提交的作答不能被草稿覆盖' }, { status: 409 });
    }
    if ((asgn.status === 'closed' && !isReturned && !asgn.allow_resubmit) || (asgn.end_time && Date.now() > Date.parse(asgn.end_time) && !asgn.allow_resubmit && !isReturned)) {
      return NextResponse.json({ error: '作业已截止，无法保存或提交' }, { status: 400 });
    }
    if (asgn.start_time && Date.parse(asgn.start_time) > Date.now()) {
      return NextResponse.json({ error: '作业尚未开始' }, { status: 400 });
    }
    if (!saveOnly) {
      // 正式提交即锁定（对标学习通）：一经提交即不再允许修改，除非退回重做或教师开放补交
      if (isCurrentlySubmitted && !isReturned) {
        if (!asgn.allow_resubmit) {
          return NextResponse.json({ error: '该作业已提交并锁定，暂无法再次提交。如需修改请联系老师退回重做或开启补交' }, { status: 400 });
        }
      }
    }

    // ── 内容合规校验（仅正式提交）──
    // 字数限制（主观题）与选择数量限制（多选）。草稿保存跳过，避免阻断中途存档。
    if (!saveOnly) {
      const qRows = validQuestionIds.length > 0
        ? db.select().from(question).where(inArray(question.id, validQuestionIds)).all()
        : [];
      const qMap = new Map(qRows.map((q) => [q.id, q]));
      for (const a of answers) {
        const q = qMap.get(Number(a.question_id));
        if (!q) continue;
        const type = q.question_type;
        const templateFiles=(q.options as {templateFiles?:{kind?:string}[]}|null)?.templateFiles;
        if (type==='attachment'&&templateFiles?.some(file=>file.kind==='report-template')) {
          let files:unknown;
          try {files=JSON.parse(a.student_answer)?.files;} catch {files=null;}
          const report=Array.isArray(files)&&files.some((file:{path?:unknown}|null)=>{
            if (typeof file?.path!=='string'||!file.path.startsWith(attachmentPathPrefix)) return false;
            const id=file.path.slice(attachmentPathPrefix.length);
            if (!/\.(docx|pdf)$/.test(id)||assignmentAttachmentOwner(id)!==studentId) return false;
            const filename=assignmentAttachmentFile(id);
            return !!filename&&existsSync(filename);
          });
          if (!report) return NextResponse.json({error:'请先上传填写完成的 Word（.docx）或 PDF 实验报告'}, {status:400});
        }
        // 主观题字数限制：富文本去标签统计纯文本长度
        if (!isObjectiveType(type)) {
          const len = htmlToPlainText(a.student_answer || '').length;
          if (q.max_chars != null && len > q.max_chars) {
            return NextResponse.json({ error: `第 ${a.question_id} 题作答超过字数上限（最多 ${q.max_chars} 字）` }, { status: 400 });
          }
          if (q.min_chars != null && len > 0 && len < q.min_chars) {
            return NextResponse.json({ error: `第 ${a.question_id} 题作答不足最低字数（至少 ${q.min_chars} 字）` }, { status: 400 });
          }
        }
        // 多选选择数量限制
        if (type === 'multiple_choice' || type === 'multi_choice') {
          const picked = (a.student_answer || '').split(',').filter(Boolean).length;
          if (q.max_select != null && picked > q.max_select) {
            return NextResponse.json({ error: `第 ${a.question_id} 题选择项过多（最多 ${q.max_select} 项）` }, { status: 400 });
          }
          if (q.min_select != null && picked < q.min_select) {
            return NextResponse.json({ error: `第 ${a.question_id} 题选择项不足（至少 ${q.min_select} 项）` }, { status: 400 });
          }
        }
      }
    }

    const result = db.transaction((tx) => {
      const rows = answers.map((a) => {
        const qid = a.question_id;
        const prev = existingMap.get(Number(qid));
        if (saveOnly) {
          // 草稿保存：仅更新答案，保持提交/退回状态不变，不触发批改
          const wasSubmitted = !!prev?.is_submitted;
          return {
            assignment_id,
            student_id: studentId,
            question_id: qid,
            student_answer: a.student_answer,
            is_submitted: prev?.is_submitted ?? false,
            submitted_at: wasSubmitted ? prev!.submitted_at : null,
            returned: prev?.returned ?? false,
            returned_at: prev?.returned_at ?? null,
            return_comment: prev?.return_comment ?? null,
          };
        }
        // 正式提交：置已提交并写时间戳；重做提交时复位 returned，重新进入批改流程
        return {
          assignment_id,
          student_id: studentId,
          question_id: qid,
          student_answer: a.student_answer,
          is_submitted: true,
          submitted_at: now,
          release_pending: !!asgn.grades_published,
          returned: false,
          returned_at: null,
          return_comment: null,
        };
      });

      if (!saveOnly && existingAnswers.length) {
        tx.update(gradingTask).set({ status: 'superseded' }).where(and(
          eq(gradingTask.assignment_id, assignment_id),
          eq(gradingTask.student_id, studentId),
          eq(gradingTask.status, 'completed'),
          inArray(gradingTask.question_id, rows.map(row => row.question_id)),
        )).run();
      }
      for (const row of rows) {
        tx.insert(answer).values(row).onConflictDoUpdate({
          target: [answer.assignment_id, answer.student_id, answer.question_id],
          set: row,
        }).run();
      }

      // 作答与对应版本的任务同时提交，事务回滚时不会留下孤立任务。
      if (!saveOnly) enqueueGrading(asgn.teacher_id, assignment_id, studentId, false);

      return tx.select()
        .from(answer)
        .where(and(
          eq(answer.assignment_id, assignment_id),
          eq(answer.student_id, studentId),
        ))
        .all();
    });

    // ── 防作弊监督：记录作答行为 + 学生端对全班查重 + 系统判疑（提交即回落 answer_monitor）──
    // 定位为「监督采集 + 系统提示 + 老师复核」，因前端 JS 可被绕过，不作绝对判罚。
    if (!saveOnly) {
      try {
        const m = monitor || {};
        const copyCount = Math.max(0, Number(m.copy_count) || 0);
        const pasteCount = Math.max(0, Number(m.paste_count) || 0);
        const blurCount = Math.max(0, Number(m.blur_count) || 0);
        const blurSeconds = Math.max(0, Number(m.blur_seconds) || 0);
        const timeSpent = Math.max(0, Number(m.time_spent_seconds) || 0);
        const pasteRecords = Array.isArray(m.paste_records)
          ? m.paste_records.slice(0, 200)
          : [];

        // 读取作业监督配置（服务端为准，防止前端伪造）
        const monitorConfig = (asgn.monitor_config as Record<string, unknown> | null) || {};

        // 对当前学生在本作业的主观题作答做班级内查重（与其余已提交同学）
        const monoSubjRows = validQuestionIds.length > 0
          ? (db.select({ id: question.id, question_type: question.question_type })
              .from(question)
              .where(inArray(question.id, validQuestionIds))
              .all())
              .filter((q) => !isObjectiveType(q.question_type))
          : [];
        let maxSimilarity = 0;
        if (monoSubjRows.length > 0) {
          let similarity = 0;
          for (const q of monoSubjRows) {
            const mine = answers.find((a) => a.question_id === q.id)?.student_answer || '';
            if (!htmlToPlainText(mine).trim()) continue;
            const peers = (db.select({ student_id: answer.student_id, student_answer: answer.student_answer })
              .from(answer)
              .where(and(
                eq(answer.assignment_id, assignment_id),
                eq(answer.question_id, q.id),
                eq(answer.is_submitted, true),
              ))
              .all())
              .filter((r) => r.student_id !== studentId);
            similarity = Math.max(similarity, submissionSimilarity(mine, peers.map(p=>p.student_answer || '')));
          }
          maxSimilarity = similarity;
        }

        // 系统判疑：极短用时 / 超高切屏（配合阈值判断）
        const minTimeSec = Number(monitorConfig.min_time_seconds) || 0;
        const maxBlur = Number(monitorConfig.max_blur_count) || 5;
        const simThreshold = Number(monitorConfig.similarity_threshold) || 0.8;
        const suspicious = assessSuspicious({
          time_spent_seconds: timeSpent,
          min_time_seconds: minTimeSec > 0 ? minTimeSec : undefined,
          blur_count: blurCount,
          max_blur: maxBlur,
          max_similarity: maxSimilarity,
          similar_threshold: simThreshold,
        });

        const monitorSnapshot = {
          copied_chars: copyCount,
          pasted_chars: pasteCount,
          time_spent_seconds: timeSpent,
          start_at: m.start_at || null,
        };

        const existingMonitor = (db.select({ id: answerMonitor.id })
          .from(answerMonitor)
          .where(and(eq(answerMonitor.assignment_id, assignment_id), eq(answerMonitor.student_id, studentId)))
          .limit(1).all())[0];
        const monitorRow = {
          assignment_id,
          student_id: studentId,
          copy_count: copyCount,
          paste_count: pasteCount,
          blur_count: blurCount,
          blur_seconds: blurSeconds,
          time_spent_seconds: timeSpent,
          paste_records: pasteRecords,
          suspicious_flag: suspicious.flag,
          suspicious_reason: suspicious.reason || null,
          monitor_snapshot: monitorSnapshot,
          updated_at: now,
        };
        if (existingMonitor) {
          db.update(answerMonitor).set(monitorRow).where(eq(answerMonitor.id, existingMonitor.id)).all();
        } else {
          db.insert(answerMonitor).values(monitorRow).run();
        }

      } catch (e) {
        console.error('Monitor persistence failed', e);
      }
    }

    // 正式提交（非草稿保存）埋点（静默，失败不影响响应）
    if (!saveOnly) {
      try {
        writeAudit({
          operatorId: studentId,
          operatorName: user.username,
          action: 'assignment_submit',
          targetType: 'assignment',
          targetId: Number(assignment_id),
          detail: `提交作业「${String(asgn.title).slice(0, 50)}」`,
        });
      } catch (auditErr) {
        console.error('Assignment submit audit error:', auditErr);
      }
    }

    saveDb();
    if (!saveOnly) gradingChanged(asgn.teacher_id);
    return NextResponse.json({
      success: true,
      data: result,
      count: result.length,
    });
  } catch (e) {
    if (e && typeof (e as { status?: number }).status === "number") return e as NextResponse;
    console.error('Submit assignment error', e instanceof Error ? e.name : 'unknown');
    return NextResponse.json({ error: '提交作业失败' }, { status: 500 });
  }
}
