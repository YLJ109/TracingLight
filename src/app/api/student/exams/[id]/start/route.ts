import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq, and, desc, inArray } from 'drizzle-orm';
import { exam, examEnroll, examAttempt, examProctorEvent } from '@/storage/database/shared/schema';
import { canStart, computeDeadline, defaultProctorConfig } from '@/lib/exam-core';

/** 开始/恢复考试：校验开考时间与报名，创建或续用 attempt，返回服务器权威 deadline */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'student');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const body = await request.json().catch(() => null);
  const deviceFp = typeof body?.device_fp === 'string' ? body.device_fp.slice(0,128) : '';
  const db = getDb();
  const examId = Number((await params).id);
  if (!Number.isSafeInteger(examId) || examId<1) return NextResponse.json({error:'考试不存在'},{status:400});

  const ex = db.select().from(exam).where(eq(exam.id, examId)).get();
  if (!ex) return NextResponse.json({ error: '考试不存在' }, { status: 404 });
  if (ex.status === 'draft') return NextResponse.json({ error: '考试尚未发布' }, { status: 403 });
  if (ex.status === 'closed' || ex.grades_published) return NextResponse.json({ error: '考试已结束' }, { status: 403 });

  const enroll = db.select().from(examEnroll).where(and(eq(examEnroll.exam_id, examId), eq(examEnroll.student_id, r.user.userId))).get();
  if (!enroll?.allow) return NextResponse.json({ error: '你不在本次考试名单中' }, { status: 403 });
  if (enroll.enroll_status === 'absent') return NextResponse.json({ error: '你已被登记缺考' }, { status: 403 });

  let attempt = db.select().from(examAttempt).where(and(eq(examAttempt.exam_id, examId), eq(examAttempt.student_id, r.user.userId))).get();
  if ((body?.resume===true && !attempt) || (attempt && attempt.enroll_id!==enroll.id) ||
      (body?.attempt_id!==undefined && body.attempt_id!==attempt?.id)) {
    return NextResponse.json({error:'考次已变更'},{status:409});
  }
  if (attempt && (attempt.status === 'submitted' || attempt.status === 'auto_submitted' || attempt.status === 'terminated')) {
    return NextResponse.json({ error: '你已交卷，无法再次进入' }, { status: 400 });
  }

  const nowMs = Date.now();
  const start = canStart(ex, nowMs, attempt);
  if (!start.ok) {
    if (start.reason === 'not_started') return NextResponse.json({ error: '考试尚未开始' }, { status: 400 });
    return NextResponse.json({ error: '考试已过截止时间' }, { status: 400 });
  }

  const proctor = (ex.proctor_config ?? defaultProctorConfig()) as ReturnType<typeof defaultProctorConfig>;

  const skipCamera = body?.skip_camera === true;
  if (skipCamera && !(proctor.require_face && proctor.allow_camera_skip === true)) {
    return NextResponse.json({ error: '本场考试不允许跳过摄像头' }, { status: 403 });
  }

  if (!attempt) {
    const { deadline } = computeDeadline(ex, nowMs);
    const startedAt=new Date(nowMs).toISOString();
    attempt = db.transaction(tx=>{
      const created=tx.insert(examAttempt).values({
        exam_id: examId, enroll_id: enroll.id, student_id: enroll.student_id,
        started_at: startedAt, deadline,
        device_fp: deviceFp, ip: request.headers.get('x-forwarded-for') || '',
        face_strategy: skipCamera ? 'skipped' : proctor.face_strategy || 'once',
      }).returning().get();
      tx.insert(examProctorEvent).values({
        exam_id:examId,student_id:created.student_id,attempt_id:created.id,type:'entry',severity:'info',created_at:startedAt,
      }).run();
      return created;
    });
    saveDb();
  } else {
    const current=attempt;
    const previous=db.select().from(examProctorEvent).where(and(
      eq(examProctorEvent.attempt_id,current.id),inArray(examProctorEvent.type,['session_heartbeat','reentry']),
    )).orderBy(desc(examProctorEvent.created_at),desc(examProctorEvent.id)).all();
    const lastEntry=previous.find(row=>row.type==='reentry');
    const heartbeat=previous.find(row=>row.type==='session_heartbeat');
    const eligible=!proctor.require_face || current.face_verified || skipCamera ||
      (current.face_strategy==='skipped' && proctor.allow_camera_skip===true);
    const resetSkip=current.face_strategy==='skipped' && proctor.allow_camera_skip!==true;
    const markSkip=skipCamera && !current.face_verified && current.face_strategy!=='skipped';
    const elapsed=nowMs-Date.parse(lastEntry?.created_at ?? current.started_at);
    const record=eligible && (elapsed>=5000 || (!lastEntry && body?.resume===true));
    if (record || markSkip || resetSkip) {
      const now=new Date(nowMs).toISOString();
      attempt=db.transaction(tx=>{
        if (record) {
          const gap=Math.max(0,Math.floor((nowMs-Date.parse(previous[0]?.created_at ?? current.started_at))/1000));
          tx.insert(examProctorEvent).values({
            exam_id:examId,attempt_id:current.id,student_id:current.student_id,
            type:'reentry',severity:'info',created_at:now,
            detail:{last_heartbeat_at:heartbeat?.created_at ?? null,gap_seconds:gap},
          }).run();
        }
        if (!markSkip && !resetSkip) return current;
        return tx.update(examAttempt).set({
          face_strategy:markSkip?'skipped':proctor.face_strategy || 'once',updated_at:now,
        }).where(eq(examAttempt.id,current.id)).returning().get();
      });
      saveDb();
    }
  }

  return NextResponse.json({ attempt, proctor_config: proctor });
}
