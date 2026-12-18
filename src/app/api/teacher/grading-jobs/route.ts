import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { batchGradeInput } from '@/lib/ai/contracts';
import { getDb, saveDb } from '@/storage/database/db';
import { z } from 'zod';
import { canGradeRoster } from '@/lib/teacher-scope';
import { activeGradingJobs, enqueueGrading, gradingChanged, readGradingJob, subscribeGrading } from '@/modules/jobs/grading-jobs';

export async function POST(request: NextRequest) {
  const teacher = await requireAuth(request, 'teacher');
  if (!teacher) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (body?.student_ids !== undefined) {
    const batch = batchGradeInput.omit({ student_id: true }).extend({
      student_ids: z.array(batchGradeInput.shape.student_id).min(1).max(1000),
    }).safeParse(body);
    if (!batch.success) return NextResponse.json({ error: '批改参数无效' }, { status: 400 });
    const { assignment_id, student_ids } = batch.data;
    const ids = [...new Set(student_ids)];
    if (!canGradeRoster(teacher.userId, assignment_id, ids)) {
      return NextResponse.json({ error: '无权批改' }, { status: 403 });
    }
    const jobs = getDb().transaction(() => ids.map(id =>
      enqueueGrading(teacher.userId, assignment_id, id, false).id));
    saveDb();
    gradingChanged(teacher.userId);
    return NextResponse.json({ success: true, data: { jobs } }, { status: 202 });
  }
  const input = batchGradeInput.safeParse(body);
  if (!input.success) return NextResponse.json({ error: '批改参数无效' }, { status: 400 });
  const { assignment_id, student_id } = input.data;
  if (!canGradeRoster(teacher.userId, assignment_id, [student_id])) {
    return NextResponse.json({ error: '无权批改' }, { status: 403 });
  }
  const job = enqueueGrading(teacher.userId, assignment_id, student_id);
  return NextResponse.json({ success: true, data: { id: job.id, status: job.status } }, { status: 202 });
}

export async function GET(request: NextRequest) {
  const teacher = await requireAuth(request, 'teacher');
  if (!teacher) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const teacherId = teacher.userId;
  const params = request.nextUrl.searchParams;
  const active = params.get('active') === '1';
  const id = params.get('id') || '';
  if (!active && !/^[a-f0-9]{64}$/.test(id)) return NextResponse.json({ error: '任务编号无效' }, { status: 400 });

  function snapshot() {
    if (active) {
      const data = activeGradingJobs(teacherId);
      return { data, done: !data.length };
    }
    const job = readGradingJob(id);
    if (!job || job.teacherId !== teacherId || !canGradeRoster(job.teacherId, job.assignmentId, [job.studentId])) return;
    return {
      data: { id, status: job.status, result: job.result, error: job.error },
      done: job.status !== 'queued' && job.status !== 'running',
    };
  }
  const first = snapshot();
  if (!first) return NextResponse.json({ error: '任务不存在' }, { status: 404 });
  const headers = { 'Cache-Control': 'private, no-store, no-transform' };
  if (params.get('stream') !== '1') return NextResponse.json({ success: true, data: first.data }, { headers });

  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      let previous = '';
      let closed = false;
      let generation = 0;
      const finish = () => {
        if (closed) return;
        cleanup();
        controller.close();
      };
      function emit(state: NonNullable<ReturnType<typeof snapshot>>) {
        const payload = JSON.stringify({ success: true, data: state.data });
        if (payload !== previous) {
          controller.enqueue(encoder.encode('data: ' + payload + '\n\n'));
          previous = payload;
        }
        if (state.done) finish();
      }
      async function update(heartbeat = false) {
        const current = ++generation;
        try {
          const viewer = await requireAuth(request, 'teacher');
          if (closed || generation !== current) return;
          const state = viewer?.userId === teacherId ? snapshot() : undefined;
          if (!state) return finish();
          if (heartbeat) previous = '';
          emit(state);
        } catch {
          finish();
        }
      }
      const unsubscribe = subscribeGrading(teacherId, () => void update());
      const heartbeat = setInterval(() => void update(true), 10000);
      const timeout = setTimeout(finish, 15 * 60 * 1000);
      cleanup = () => {
        closed = true;
        clearInterval(heartbeat);
        clearTimeout(timeout);
        unsubscribe();
        request.signal.removeEventListener('abort', finish);
      };
      if (request.signal.aborted) return finish();
      request.signal.addEventListener('abort', finish, { once:true });
      emit(first);
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, { headers: { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' } });
}
