import { readFile } from 'node:fs/promises';
import { and, eq, like } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { attachmentReferenceMatches, assignmentAttachmentFile, assignmentAttachmentOwner } from '@/lib/assignment-attachments';
import { requireAuth } from '@/lib/server-auth';
import { canGradeRoster } from '@/lib/teacher-scope';
import { getDb } from '@/storage/database/db';
import { answer, assignment, question } from '@/storage/database/shared/schema';

const missing = () => NextResponse.json({error: '附件不存在'}, {status:404, headers: {'Cache-Control':'private, no-store'}});

export async function GET(request: NextRequest, context: {params: Promise<{file: string}>}) {
  const viewer = await requireAuth(request);
  if (!viewer) return NextResponse.json({error:'未登录'}, {status:401});
  const {file} = await context.params;
  const owner = assignmentAttachmentOwner(file);
  const filename = assignmentAttachmentFile(file);
  if (!owner || !filename) return missing();

  let allowed = viewer.role === 'student' && owner === viewer.userId;
  if (viewer.role === 'teacher') {
    const submitted = getDb().select({answer:answer.student_answer, assignmentId:assignment.id})
      .from(answer)
      .innerJoin(assignment, eq(answer.assignment_id, assignment.id))
      .innerJoin(question, eq(answer.question_id, question.id))
      .where(and(eq(answer.student_id,owner), eq(answer.is_submitted,true), eq(assignment.teacher_id,viewer.userId),
        eq(question.question_type,'attachment'), like(answer.student_answer, '%' + file + '%')))
      .all();
    allowed = submitted.some(row => attachmentReferenceMatches(row.answer,file) && canGradeRoster(viewer.userId,row.assignmentId,[owner]));
  }
  if (!allowed) return missing();

  try {
    const bytes = await readFile(filename);
    return new NextResponse(new Uint8Array(bytes), {headers:{
      'Content-Type':'application/octet-stream',
      'Content-Disposition':'attachment; filename="' + file + '"',
      'X-Content-Type-Options':'nosniff',
      'Cache-Control':'private, no-store',
    }});
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return missing();
    throw error;
  }
}
