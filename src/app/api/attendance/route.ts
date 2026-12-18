import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { action, attendanceList, changeAttendance, AttendanceError } from '@/services/attendance';

async function handle(req:NextRequest) {
  const { user, status } = await requireAuthWithStatus(req);
  if (!user) return NextResponse.json({error:'请重新登录'},{status});
  try {
    if (req.method==='GET') {
      const courseId = Number(req.nextUrl.searchParams.get('course_id'));
      if ((user.role==='teacher'||req.nextUrl.searchParams.has('course_id')) && (!Number.isSafeInteger(courseId)||courseId<=0)) throw new AttendanceError('课程参数错误',400);
      const page=Number(req.nextUrl.searchParams.get('page')??1);
      if (!Number.isSafeInteger(page)||page<1||page>100000) throw new AttendanceError('页码无效',400);
      const result=attendanceList(user,courseId,page);
      if(req.nextUrl.searchParams.has('qr')) {
        const target=result.sessions.find(s=>s.id===Number(req.nextUrl.searchParams.get('qr')));
        if(user.role!=='teacher'||!target||!('code' in target)||!target.code)
          throw new AttendanceError('仅任课教师可显示进行中的签到码');
        const origin=new URL(req.headers.get('referer')||req.url).origin;
        if(new URL(origin).host!==req.headers.get('host')) throw new AttendanceError('请从本平台打开');
        const local=path.resolve(process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python');
        const png=await new Promise<Buffer>((resolve,reject)=>{
          const child=execFile(existsSync(local)?local:'python',['-B','services/maintenance/attendance_qr.py'],
            {encoding:'buffer',timeout:10000,windowsHide:true},(err,stdout)=>err?reject(err):resolve(stdout));
          child.stdin?.on('error',reject);
          child.stdin?.end(origin+'/student/attendance#sign='+target.id+'-'+target.code);
        });
        return new NextResponse(new Uint8Array(png),{headers:{'Content-Type':'image/png','Cache-Control':'private, no-store'}});
      }
      return NextResponse.json(result,{headers:{'Cache-Control':'private, no-store'}});
    }
    const parsed = action.safeParse(await req.json().catch(()=>null));
    if (!parsed.success) throw new AttendanceError('请检查签到参数',400);
    return NextResponse.json(changeAttendance(user,parsed.data));
  } catch (err) {
    if (err instanceof AttendanceError) return NextResponse.json({error:err.message},{status:err.status});
    console.error('Attendance operation failed',err);
    return NextResponse.json({error:'签到服务异常，请刷新后重试'},{status:500});
  }
}
export { handle as GET, handle as POST };
