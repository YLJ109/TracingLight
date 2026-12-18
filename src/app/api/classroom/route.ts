import { NextRequest, NextResponse } from 'next/server';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { getGroupFile, command, listActivities, runActivity, ClassroomError } from '@/services/classroom';

async function handle(req:NextRequest) {
  const { user, status } = await requireAuthWithStatus(req);
  if (!user) return NextResponse.json({error:'请重新登录'},{status});
  try {
    if (req.method==='GET') {
      if(req.nextUrl.searchParams.has('file')) {
        const file=getGroupFile(user,Number(req.nextUrl.searchParams.get('file')),Number(req.nextUrl.searchParams.get('team')));
        return new NextResponse(new Uint8Array(Buffer.from(file.payload,'base64')),{headers:{
          'Content-Type':'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
          'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.filename).replaceAll("'","%27"),
        }});
      }
      const courseId = Number(req.nextUrl.searchParams.get('course_id'));
      if ((user.role==='teacher'||req.nextUrl.searchParams.has('course_id')) && (!Number.isSafeInteger(courseId)||courseId<=0)) throw new ClassroomError('课程参数错误',400);
      const page=Number(req.nextUrl.searchParams.get('page')??1);
      if (!Number.isSafeInteger(page)||page<1||page>100000) throw new ClassroomError('页码无效',400);
      return NextResponse.json(listActivities(user,courseId,page),{headers:{'Cache-Control':'private, no-store'}});
    }
    const parsed = command.safeParse(await req.json().catch(()=>null));
    if (!parsed.success) throw new ClassroomError('请检查活动内容、选项和时长',400);
    return NextResponse.json(runActivity(user,parsed.data));
  } catch (err) {
    if (err instanceof ClassroomError) return NextResponse.json({error:err.message},{status:err.status});
    console.error('Classroom operation failed',err);
    return NextResponse.json({error:'课堂服务异常，请刷新后重试'},{status:500});
  }
}
export { handle as GET, handle as POST };
