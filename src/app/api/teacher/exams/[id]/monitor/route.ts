import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { eq, and, inArray } from 'drizzle-orm';
import { exam, notification, examEnroll, examAttempt, examProctorEvent, user, classInfo } from '@/storage/database/shared/schema';
import { finalizeExamSubmission } from '@/lib/exam-submit';
import { heartbeatGapSeconds } from '@/lib/exam-core';

/** 实时监考墙：学生 × 尝试 × 事件（含人脸/设备/风险），供教师轮询 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'teacher');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const examId = parseInt((await params).id);
  const row = (await db.select().from(exam).where(eq(exam.id, examId)).execute())[0];
  if (!row) return NextResponse.json({ error: '考试不存在' }, { status: 404 });
  if (row.teacher_id !== r.user.userId) return NextResponse.json({ error: '无权限' }, { status: 403 });

  const enrolls = await db.select().from(examEnroll).where(eq(examEnroll.exam_id, examId)).execute();
  const studentIds = enrolls.map((e) => e.student_id);
  const students = studentIds.length
    ? await db.select({ id: user.id, real_name: user.real_name, username: user.username, class_id: user.class_id }).from(user).where(inArray(user.id, studentIds)).execute()
    : [];
  const classNames = new Map<number, string>();
  (await db.select({ id: classInfo.id, name: classInfo.name }).from(classInfo).execute()).forEach((c) => classNames.set(c.id, c.name));
  const attempts = await db.select().from(examAttempt).where(eq(examAttempt.exam_id, examId)).execute();
  const events = await db.select().from(examProctorEvent).where(eq(examProctorEvent.exam_id, examId)).execute();

  const attemptBySid = new Map(attempts.map((a) => [a.student_id, a]));
  const eventsBySid = new Map<number, typeof events>();
  for (const ev of events) {
    const key = ev.student_id;
    if (!eventsBySid.has(key)) eventsBySid.set(key, []);
    eventsBySid.get(key)!.push(ev);
  }

  const nowMs = Date.now();
  const list = enrolls.map((en) => {
    const stu = students.find((s) => s.id === en.student_id);
    const att = attemptBySid.get(en.student_id) || null;
    const history=(eventsBySid.get(en.student_id) || []).filter(ev=>ev.attempt_id===att?.id)
      .sort((a,b)=>(a.created_at??'').localeCompare(b.created_at??'') || a.id-b.id);
    const evs=history.filter(ev=>ev.type!=='session_heartbeat');
    const heartbeat=history.find(ev=>ev.type==='session_heartbeat')?.created_at ?? null;
    const entries=evs.filter(ev=>ev.type==='reentry');
    const lastContact=entries.at(-1)?.created_at;
    const gap=att ? Math.max(0,Math.floor((nowMs-Math.max(Date.parse(att.started_at),
      Date.parse(heartbeat??'')||0,Date.parse(lastContact??'')||0))/1000)) : 0;
    const recent = evs[evs.length - 1] || null;
    let state: string;
    if (att && ['submitted', 'auto_submitted', 'terminated'].includes(att.status ?? '')) state = 'submitted';
    else if (att && att.status === 'in_progress') state = nowMs >= new Date(att.deadline).getTime() ? 'expired' : 'active';
    else if (en.enroll_status === 'absent') state = 'absent';
    else state = att ? 'paused' : 'pending';
    return {
      student: stu ? { id: stu.id, real_name: stu.real_name, username: stu.username, class_name: stu.class_id != null ? (classNames.get(stu.class_id) || '') : '' } : { id: en.student_id, real_name: '', username: '', class_name: '' },
      enroll_status: en.enroll_status, allow: en.allow,
      state,
      last_heartbeat_at:heartbeat,reentry_count:entries.length,
      heartbeat_gap_seconds:state==='active' && gap>=heartbeatGapSeconds(row.proctor_config) ? gap : null,
      attempt: att ? { id: att.id, started_at: att.started_at, deadline: att.deadline, submitted_at: att.submitted_at, status: att.status, risk_score: att.risk_score, risk_flags: att.risk_flags, switch_count: att.switch_count, fullscreen_exit_count: att.fullscreen_exit_count, face_verified: att.face_verified, face_strategy: att.face_strategy, submitted_via: att.submitted_via, device_fp: att.device_fp } : null,
      events: evs.slice(-20).map((ev) => ({ id: ev.id, type: ev.type, severity: ev.severity, detail: ev.detail, created_at: ev.created_at })),
      recent_event: recent ? { type: recent.type, severity: recent.severity, created_at: recent.created_at } : null,
    };
  });

  return NextResponse.json({ exam: { id: row.id, title: row.title, status: row.status, start_at: row.start_at, end_at: row.end_at, config: row.proctor_config }, rows: list },
    {headers:{'Cache-Control':'private, no-store'}});
}

/** 监考动作：终止考试 / 延长时限 / 发起提醒 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireAuthWithStatus(request, 'teacher');
  if (!r.user) return NextResponse.json({ error: null }, { status: r.status });
  const db = getDb();
  const examId = parseInt((await params).id);
  const row = (await db.select().from(exam).where(eq(exam.id, examId)).execute())[0];
  if (!row) return NextResponse.json({ error: '考试不存在' }, { status: 404 });
  if (row.teacher_id !== r.user.userId) return NextResponse.json({ error: '无权限' }, { status: 403 });

  const body = await request.json().catch(() => null);
  if (!Array.isArray(body?.student_ids)||!body.student_ids.length||!['extend','remind','terminate'].includes(body.action))
    return NextResponse.json({error:'请选择考生及操作'},{status:400});
  const ids=[...new Set<number>(body.student_ids)];
  const list=db.select().from(examAttempt).where(and(eq(examAttempt.exam_id,examId),inArray(examAttempt.student_id,ids))).all();
  if(row.status==='closed'||ids.length!==list.length||list.some(a=>a.status!=='in_progress'||Date.parse(a.deadline)<=Date.now()))
    return NextResponse.json({error:'仅可操作正在作答的考生，请刷新名单'},{status:409});
  const minutes=body.extra_minutes;
  if(body.action==='extend' && (!Number.isInteger(minutes)||minutes<1||minutes>1440))
    return NextResponse.json({error:'延长时间须为 1 至 1440 分钟'},{status:400});
  for(const att of list) {
    if(body.action==='terminate') {
      const result=await finalizeExamSubmission(att.id,'terminate',[]);
      if(!result.submitted)return NextResponse.json({error:'部分答卷未确认，请刷新后核对'},{status:409});
    } else if(body.action==='extend') {
      db.update(examAttempt).set({deadline:new Date(Date.parse(att.deadline)+minutes*60000).toISOString()})
        .where(and(eq(examAttempt.id,att.id),eq(examAttempt.status,'in_progress'))).run();
    } else {
      db.insert(notification).values({user_id:att.student_id,type:'exam',title:'监考提醒',
        content:'请留意《'+row.title+'》剩余作答时间',link:'/student/exams/'+examId}).run();
    }
  }
  saveDb();
  return NextResponse.json({ok:true,count:list.length});
}
