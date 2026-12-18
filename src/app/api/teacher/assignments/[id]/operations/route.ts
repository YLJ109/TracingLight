import { NextRequest, NextResponse } from 'next/server';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { AssignmentIssue, operation, previewOperations, runOperation } from '@/services/assignment-operations';

async function handle(request:NextRequest, context:{params:Promise<{id:string}>}) {
  const {user,status} = await requireAuthWithStatus(request,'teacher');
  if (!user) return NextResponse.json({error:'请用教师账号登录'},{status});
  const id = Number((await context.params).id);
  const invalid = () => NextResponse.json({error:'请核对作业和填写内容'},{status:400});
  if (!Number.isSafeInteger(id) || id<=0) return invalid();
  try {
    if (request.method==='GET') {
      const mode = request.nextUrl.searchParams.get('mode');
      if (mode!=='copy' && mode!=='remind') return invalid();
      return NextResponse.json(previewOperations(user.userId,id,mode),{headers:{'Cache-Control':'private, no-store'}});
    }
    const body = operation.safeParse(await request.json().catch(()=>null));
    if (!body.success) return invalid();
    return NextResponse.json(runOperation(user,id,body.data));
  } catch (error) {
    if (error instanceof AssignmentIssue) return NextResponse.json({error:error.message},{status:error.status});
    console.error('Assignment operation failed',error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({error:'操作结果未确认，请刷新后核对'},{status:500});
  }
}
export {handle as GET,handle as POST};
