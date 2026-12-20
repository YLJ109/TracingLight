import { readFile } from 'node:fs/promises';
import { NextRequest, NextResponse } from 'next/server';
import { assignmentAttachmentFile } from '@/lib/assignment-attachments';
import { canAccessAttachment } from '@/lib/attachment-access';
import { requireAuth } from '@/lib/server-auth';

const missing = () => NextResponse.json({error: '附件不存在'}, {status:404, headers: {'Cache-Control':'private, no-store'}});

export async function GET(request: NextRequest, context: {params: Promise<{file: string}>}) {
  const viewer = await requireAuth(request);
  if (!viewer) return NextResponse.json({error:'未登录'}, {status:401});
  const {file} = await context.params;
  const filename = assignmentAttachmentFile(file);
  if (!filename) return missing();
  if (!canAccessAttachment(viewer, file)) return missing();

  try {
    const bytes = await readFile(filename);
    const suggested=request.nextUrl.searchParams.get('name')?.trim();
    const suffix=file.slice(file.lastIndexOf('.'));
    const name=suggested && suggested.length<=255 && /[^.]/.test(suggested) &&
      !/[\\/:*?"<>|\u0000-\u001f\u007f]/.test(suggested) && suggested.toLowerCase().endsWith(suffix) ? suggested : file;
    const encoded=encodeURIComponent(name.toWellFormed()).replace(/[!'()*]/g,char=>'%'+char.charCodeAt(0).toString(16));
    return new NextResponse(new Uint8Array(bytes), {headers:{
      'Content-Type':'application/octet-stream',
      'Content-Disposition':`attachment; filename="${file}"; filename*=UTF-8''${encoded}`,
      'X-Content-Type-Options':'nosniff',
      'Cache-Control':'private, no-store',
    }});
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return missing();
    throw error;
  }
}
