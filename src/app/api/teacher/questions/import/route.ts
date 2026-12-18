import { NextRequest, NextResponse } from 'next/server';
import { requireAuthWithStatus } from '@/lib/server-auth';
import { importQuestions, ImportIssue, office } from '@/services/question-import';

const limit = 2*1024*1024;
async function body(request:NextRequest) {
  const reader = request.body?.getReader();
  if (!reader) throw new ImportIssue('请先选择文件');
  const chunks:Uint8Array[] = [];
  let size = 0;
  while (true) {
    const {done,value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size>limit) {
      await reader.cancel();
      throw new ImportIssue('文件不能超过 2 MiB',413);
    }
    chunks.push(value);
  }
  if (!size) throw new ImportIssue('文件为空');
  return Buffer.concat(chunks);
}

async function handle(request:NextRequest) {
  const {user,status} = await requireAuthWithStatus(request,'teacher');
  if (!user) return NextResponse.json({error:'请用教师账号登录'},{status});
  const params = request.nextUrl.searchParams;
  const format = params.get('format');
  try {
    if (format!=='docx' && format!=='xlsx') throw new ImportIssue('仅支持 .docx 或 .xlsx 表格');
    if (request.method==='GET') {
      const mime = format==='xlsx'?'spreadsheetml.sheet':'wordprocessingml.document';
      return new Response(new Uint8Array(await office(format)),{headers:{
        'Content-Type':'application/vnd.openxmlformats-officedocument.'+mime,
        'Content-Disposition':'attachment; filename="questions.'+format+'"',
        'Cache-Control':'private, no-store',
      }});
    }
    const course = Number(params.get('course_id'));
    const point = Number(params.get('point_id'));
    if (![course,point].every(n=>Number.isSafeInteger(n)&&n>0)) throw new ImportIssue('请选择课程和默认知识点');
    const digest = request.headers.get('X-Import-Preview');
    if (digest!==null && !/^[a-f0-9]{64}$/.test(digest)) throw new ImportIssue('请重新预览');
    const result = await importQuestions(user,course,point,format,await body(request),digest);
    return NextResponse.json(result,{headers:{'Cache-Control':'private, no-store'}});
  } catch (error) {
    if (error instanceof ImportIssue) return NextResponse.json({error:error.message},{status:error.status});
    console.error('Question import failed',error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({error:'导入未确认，请刷新题库后重试'},{status:500});
  }
}
export {handle as GET,handle as POST};
