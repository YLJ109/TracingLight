import { NextRequest, NextResponse } from 'next/server';
import { getDb,saveDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { z } from 'zod';
import { eq, and, inArray, desc } from 'drizzle-orm';
import { exam, examAttempt, examEnroll, examProctorEvent } from '@/storage/database/shared/schema';
import { defaultProctorConfig, fullscreenLimit, heartbeatGapSeconds } from '@/lib/exam-core';
import { examSubmissionAnswers, finalizeExamSubmission } from '@/lib/exam-submit';

const count = z.number().int().min(0).max(100000).optional();
const report = z.object({
  attempt_id:z.number().int().positive().optional(),
  revision:z.number().int().nonnegative().optional(),
  answers:examSubmissionAnswers.optional(),
  switch_count:count, fullscreen_exit_count:count,
  events:z.array(z.object({
    type:z.string().regex(/^[a-z_]{1,40}$/),
    severity:z.enum(['info','warn','red','critical']).optional(),
    detail:z.object({count,key:z.string().max(24).optional()}).optional(),
  })).max(20).default([]),
});

/** 上报防作弊事件 + 同步尝试计数；超限时服务端权威触发自动交卷 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'student');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const examId = Number((await params).id);
  if (!Number.isSafeInteger(examId) || examId<1) return NextResponse.json({error:'考试不存在'},{status:400});

  const input = report.safeParse(await request.json().catch(()=>null));
  if (!input.success) return NextResponse.json({error:'监考事件格式无效'},{status:400});
  const body = input.data;
  const heartbeat=body.events.some(e=>e.type==='heartbeat');
  if ((heartbeat && !body.attempt_id) || body.events.some(e=>['entry','reentry','session_heartbeat','heartbeat_restored'].includes(e.type))) {
    return NextResponse.json({error:'监考事件格式无效'},{status:400});
  }
  const attempt = db.select().from(examAttempt).where(and(eq(examAttempt.exam_id,examId),eq(examAttempt.student_id,r.user.userId))).get();
  if (!attempt) return NextResponse.json({error:'尚未入场'},{status:403});
  if (body.attempt_id!==undefined && body.attempt_id!==attempt.id) return NextResponse.json({error:'考次已变更'},{status:409});
  if (attempt.status!=='in_progress') return NextResponse.json({
    ok:true,finished:['submitted','auto_submitted','terminated'].includes(attempt.status??''),
  });
  const paper=db.select().from(exam).where(eq(exam.id,examId)).get();
  if (!paper || paper.status==='draft' || paper.status==='closed' || paper.grades_published ||
      !(Date.parse(paper.start_at) <= Date.now())) return NextResponse.json({error:'本场考试未开放'},{status:403});
  const roster=db.select().from(examEnroll).where(and(eq(examEnroll.id,attempt.enroll_id),
    eq(examEnroll.exam_id,examId),eq(examEnroll.student_id,r.user.userId))).get();
  if (!roster?.allow || roster.enroll_status==='absent') return NextResponse.json({error:'请核对考试名单'},{status:403});
  if (body.answers) {
    const ids = new Set(paper.question_ids as number[]);
    if (body.attempt_id === undefined || body.revision === undefined ||
        body.answers.some(a=>!ids.delete(a.question_id))) {
      return NextResponse.json({error:'请核对考次、答卷版本和题目'},{status:400});
    }
  }
  const config=(paper.proctor_config ?? defaultProctorConfig()) as ReturnType<typeof defaultProctorConfig>;
  const now = new Date().toISOString();
  if (heartbeat && Date.parse(attempt.deadline)>Date.now()) {
    if (config.require_face && !attempt.face_verified && !(attempt.face_strategy==='skipped' && config.allow_camera_skip===true)) {
      return NextResponse.json({error:'请先完成考前单人检测'},{status:403});
    }
    // Keep a single server timestamp per attempt. Routine heartbeats use the existing
    // periodic persistence cycle rather than exporting the whole database per student.
    const history=db.select().from(examProctorEvent).where(and(eq(examProctorEvent.attempt_id,attempt.id),
      inArray(examProctorEvent.type,['session_heartbeat','reentry']))).orderBy(desc(examProctorEvent.created_at)).all();
    const previousBeat=history.find(e=>e.type==='session_heartbeat');
    const gap=Math.floor((Date.parse(now)-Date.parse(history[0]?.created_at ?? attempt.started_at))/1000);
    const base={exam_id:examId,attempt_id:attempt.id,student_id:attempt.student_id,severity:'info',created_at:now};
    db.transaction(tx=>{
      if (previousBeat) tx.update(examProctorEvent).set({created_at:now}).where(eq(examProctorEvent.id,previousBeat.id)).run();
      else tx.insert(examProctorEvent).values({...base,type:'session_heartbeat'}).run();
      if (gap>=heartbeatGapSeconds(config)) tx.insert(examProctorEvent).values({
        ...base,type:'heartbeat_restored',detail:{gap_seconds:gap,last_heartbeat_at:previousBeat?.created_at ?? null},
      }).run();
    });
  }
  const previous=attempt.fullscreen_exit_count ?? 0;
  const switches=attempt.switch_count ?? 0;
  const events=body.events.filter(ev=>ev.type!=='heartbeat');
  const switchCount = Math.max(switches,body.switch_count ?? switches+events.filter(e=>e.type==='switch_away').length);
  const feCount = config.fullscreen_locked===false ? previous :
    Math.max(previous,body.fullscreen_exit_count ?? previous+events.filter(e=>e.type==='fullscreen_exit').length);
  const riskScore = Math.min(100,switchCount*20+feCount*15);
  const changed=feCount>previous || switchCount>switches;
  if (events.length || changed) {
    const flags = new Set((attempt.risk_flags as string[] | null) ?? []);
    db.transaction(tx=>{
      for (const ev of events) {
        if (ev.type==='fullscreen_exit' && feCount<=previous) continue;
        if (ev.type==='switch_away' && switchCount<=switches) continue;
        if (['fullscreen_exit','switch_away','devtools','copy','paste','overlay','script_blocked'].includes(ev.type)) flags.add(ev.type);
        tx.insert(examProctorEvent).values({
          exam_id:examId,attempt_id:attempt.id,student_id:attempt.student_id,
          type:ev.type,severity:ev.severity ?? 'warn',detail:ev.detail ?? {},created_at:now,
        }).run();
      }
      tx.update(examAttempt).set({
        switch_count:switchCount,fullscreen_exit_count:feCount,risk_score:riskScore,
        risk_flags:[...flags],updated_at:now,
      }).where(eq(examAttempt.id,attempt.id)).run();
    });
  }
  const limit=fullscreenLimit(config);
  const over=limit!==null && config.fullscreen_locked!==false && feCount>limit;
  if (over || switchCount>(config.max_switch ?? 3) || Date.parse(attempt.deadline)<=Date.now()) {
    const result=await finalizeExamSubmission(attempt.id,'exceed',body.answers,body.revision);
    saveDb();
    if (!result.submitted) return NextResponse.json({error:'提交未确认，请核对答卷'},{status:409});
    return NextResponse.json({ok:true,auto_submitted:true,used_saved_answers:result.usedSavedAnswers,
      reason:over?'fullscreen_overflow':switchCount>(config.max_switch??3)?'switch_overflow':'timeout'});
  }
  if (changed) saveDb();
  return NextResponse.json({ok:true,now:Date.now(),deadline:attempt.deadline,risk_score:riskScore,
    switch_count:switchCount,fullscreen_exit_count:feCount});
}
