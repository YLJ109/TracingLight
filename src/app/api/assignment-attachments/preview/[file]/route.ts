import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { assignmentAttachmentFile } from '@/lib/assignment-attachments';
import { canAccessAttachment } from '@/lib/attachment-access';
import { requireAuth } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

const missing = () => NextResponse.json({ error: '附件不存在' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });

/** 在线预览用 MIME：让浏览器/前端渲染器按正确类型处理文档。 */
const PREVIEW_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8', '.html': 'text/plain; charset=utf-8', '.htm': 'text/plain; charset=utf-8',
  '.json': 'text/plain; charset=utf-8', '.xml': 'text/plain; charset=utf-8',
};

/**
 * 附件在线预览接口。
 * 与下载接口共用 canAccessAttachment 权限校验，仅响应头不同：
 * 这里用 inline + 精确 Content-Type，供浏览器内文档渲染器读取；
 * 下载接口仍用 attachment 强制另存。
 */
export async function GET(request: NextRequest, context: { params: Promise<{ file: string }> }) {
  const viewer = await requireAuth(request);
  if (!viewer) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const { file } = await context.params;
  const filename = assignmentAttachmentFile(file);
  if (!filename) return missing();
  if (!canAccessAttachment(viewer, file)) return missing();

  try {
    const bytes = await readFile(filename);
    const pageParam = request.nextUrl.searchParams.get('page');
    if (pageParam !== null && extname(file).toLowerCase() === '.pdf') {
      const page=Number(pageParam);
      if (!Number.isSafeInteger(page)||page<1) return missing();
      const { PDFParse }=await import('pdf-parse');
      const parser=new PDFParse({data:new Uint8Array(bytes),stopAtErrors:true,maxImageSize:16000000});
      try {
        const info=await parser.getInfo({parsePageInfo:true,partial:[page]});
        const dimensions=info.pages.find(item=>item.pageNumber===page);
        if (!dimensions || dimensions.width<=0 || dimensions.height<=0) return missing();
        const scale=Math.min(1300/dimensions.width,1800/dimensions.height,2.5);
        const image=(await parser.getScreenshot({partial:[page],scale,imageDataUrl:false})).pages[0];
        if (!image?.data.length) return missing();
        return new NextResponse(new Uint8Array(image.data),{headers:{
          'Content-Type':'image/png','X-Document-Pages':String(info.total),'Cache-Control':'private, no-store',
          'X-Content-Type-Options':'nosniff',
        }});
      } finally {await parser.destroy();}
    }
    const mime = PREVIEW_MIME[extname(file).toLowerCase()] || 'application/octet-stream';
    // 文件名仅用于同源展示，浏览器地址即附件 id，不含用户可控标题，避免头注入。
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': mime,
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return missing();
    return NextResponse.json({error:'无法预览此附件，请下载原件'}, {status:422,headers:{'Cache-Control':'private, no-store'}});
  }
}
