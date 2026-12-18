import { NextRequest, NextResponse } from 'next/server';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { captureScope, captureTimes, readCapture } from '@/services/exam-captures';

const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};

export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  const auth=await requireAuthWithStatus(request,'teacher');
  if(!auth.user) return NextResponse.json({error:'请登录教师端'},{status:auth.status,headers});
  const query=request.nextUrl.searchParams;
  try {
    const scope=captureScope(Number((await params).id),Number(query.get('attempt_id')),auth.user);
    if(!scope) return NextResponse.json({error:'无权查看该考次'},{status:403,headers});
    if(!query.has('at')) return NextResponse.json({captures:captureTimes(scope)},{headers});
    const image=readCapture(scope,Number(query.get('at')));
    if(!image) return NextResponse.json({error:'截图不存在或已过期'},{status:404,headers});
    return new NextResponse(image,{headers:{...headers,'Content-Type':'image/jpeg'}});
  } catch {
    return NextResponse.json({error:'读取截图失败，请重试'},{status:500,headers});
  }
}
