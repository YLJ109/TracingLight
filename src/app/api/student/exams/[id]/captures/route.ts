import { NextRequest, NextResponse } from 'next/server';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { captureScope, readCaptureRequest, storeCapture, tooSoon } from '@/services/exam-captures';

export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  const auth=await requireAuthWithStatus(request,'student');
  if(!auth.user) return NextResponse.json({error:'请重新登录学生端'},{status:auth.status});
  const examId=Number((await params).id);
  const attemptId=Number(request.headers.get('x-attempt-id'));
  const denied=()=>NextResponse.json({error:'当前考试无法接收截图'},{status:403});
  const busy=()=>NextResponse.json({error:'请等待下一次采集'},{status:429});
  try {
    const initial=captureScope(examId,attemptId,auth.user);
    if(!initial) return denied();
    if(tooSoon(initial)) return busy();
    const jpeg=await readCaptureRequest(request);
    if(!jpeg) return NextResponse.json({error:'请上传不超过 400 KiB 的有效 JPEG 截图'},{status:400});
    const scope=captureScope(examId,attemptId,auth.user);
    if(!scope || scope.dir!==initial.dir || request.signal.aborted) return denied();
    const at=storeCapture(scope,jpeg);
    if(!at) return busy();
    return NextResponse.json({ok:true,captured_at:at});
  } catch {
    return NextResponse.json({error:'截图保存失败，请稍后重试'},{status:500});
  }
}
