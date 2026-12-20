import { NextRequest, NextResponse } from 'next/server';
import { assignmentAttachmentFile } from '@/lib/assignment-attachments';
import { canAccessAttachment } from '@/lib/attachment-access';
import { readDocumentPreview } from '@/lib/file-extract';
import { requireAuth } from '@/lib/server-auth';

const result = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: NextRequest, context: { params: Promise<{ file: string }> }) {
  const viewer = await requireAuth(request);
  if (!viewer) return result({ error: '未登录' }, 401);
  const { file } = await context.params;
  const filename = assignmentAttachmentFile(file);
  if (!filename || !canAccessAttachment(viewer, file)) return result({ error: '附件不存在' }, 404);

  try {
    const document = await readDocumentPreview(filename);
    if (document.error) return result({ error: '文件解析失败，请查看原件' }, 422);
    return result(document);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return result({ error: '附件不存在' }, 404);
    return result({ error: '文件解析失败，请查看原件' }, 422);
  }
}
