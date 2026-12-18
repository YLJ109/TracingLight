import { apiFetch } from './api-fetch';

const endpoint = '/api/teacher/grading-jobs';
type Job = { id:string; status:string; result?:unknown; error?:string };
type ActiveJob = { id:string; assignmentId:number; studentId:number };

// Subscriptions are read-only. Even if a proxy buffers SSE, fall back to GET, never POST.
function observe<T>(query:string, signal:AbortSignal, consume:(data:T)=>boolean) {
  const url = endpoint + '?' + query;
  return new Promise<void>((resolve,reject) => {
    let source: EventSource | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;
    let retries = 0;
    function finish(error?:Error) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      source?.close();
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve();
    }
    function abort() { finish(new Error('批改仍在后台进行，稍后可重新查看')); }
    async function poll() {
      source?.close();
      source = undefined;
      clearTimeout(timer);
      if (closed) return;
      try {
        const response = await apiFetch(url, {
          method:'GET', cache:'no-store', signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),
        });
        if (response.status >= 400 && response.status < 500) return finish(new Error('任务不可见，请刷新页面检查权限'));
        if (!response.ok) throw new Error();
        const { data } = await response.json();
        if (closed) return;
        if (consume(data)) return finish();
        retries = 0;
        timer = setTimeout(poll, 1500);
      } catch {
        if (closed) return;
        if (++retries > 3) return finish(new Error('批改状态暂不可用，请刷新后查看'));
        timer = setTimeout(poll, 2000 * retries);
      }
    }
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once:true });
    try {
      source = new EventSource(url + '&stream=1');
      timer = setTimeout(poll, 15000);
      source.onerror = () => { if (source) void poll(); };
      source.onmessage = event => {
        if (closed || !source) return;
        clearTimeout(timer);
        try {
          if (consume(JSON.parse(event.data).data)) return finish();
          timer = setTimeout(poll, 25000);
        } catch { void poll(); }
      };
    } catch { void poll(); }
  });
}

export function observeActive(signal:AbortSignal, onChange:(jobs:ActiveJob[])=>boolean) {
  return observe<ActiveJob[]>('active=1',signal,onChange);
}

export async function batchGradeJob(input: { assignment_id: number; student_id: number }, signal:AbortSignal): Promise<Response> {
  const submitted = await apiFetch(endpoint, {method:'POST', signal, body: JSON.stringify(input)});
  if (!submitted.ok) return submitted;
  const receipt = await submitted.json();
  return waitForJob(receipt.data.id, signal);
}

export async function gradeClass(assignment_id: number, student_ids: number[], signal:AbortSignal, progress:(n:number)=>void) {
  const response = await apiFetch(endpoint, {method:'POST', signal, body:JSON.stringify({ assignment_id, student_ids })});
  const receipt = await response.json();
  if (!response.ok) throw new Error(receipt.error || '提交失败');
  let failed = 0;
  let count = receipt.data.jobs.length;
  for (const id of receipt.data.jobs) {
    signal.throwIfAborted();
    progress(count--);
    const status = await waitForJob(id, signal);
    const result = await status.json();
    if (!status.ok || result.data?.failed_count) failed++;
  }
  if (failed) throw new Error(`${failed} 名学生批改未完成，请重试`);
}

async function waitForJob(id: string, signal:AbortSignal) {
  let result: Response | undefined;
  const deadline = AbortSignal.any([signal,AbortSignal.timeout(15*60*1000)]);
  await observe<Job>('id=' + encodeURIComponent(id), deadline, data => {
    if (data.id !== id) throw new Error('任务编号不匹配');
    if (data.status === 'succeeded' || data.status === 'partial') {
      result = Response.json({ success:true, data:data.result });
    }
    if (data.status === 'failed') result = Response.json({ success:false, error:data.error || '批改失败，请重试' }, { status:422 });
    return !!result;
  });
  return result!;
}
