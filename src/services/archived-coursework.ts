import { assignmentAttachmentFile, assignmentAttachmentOwner, attachmentPathPrefix } from '@/lib/assignment-attachments';
import { parseArchivedQuestions } from '@/lib/archived-question-parser';
import { readDocumentPreview } from '@/lib/file-extract';

export async function readArchivedCoursework(response: string | null, studentId: number) {
  try {
    const data = JSON.parse(response || '{}') as { files?: Array<{ path?: string }> };
    if (!Array.isArray(data.files)) return [];
    const path = data.files.find(file => file?.path?.startsWith(attachmentPathPrefix) && file.path.endsWith('.docx'))?.path;
    if (!path) return [];
    const id = path.slice(attachmentPathPrefix.length);
    const filename = assignmentAttachmentFile(id);
    if (!filename || assignmentAttachmentOwner(id) !== studentId) return [];
    const preview = await readDocumentPreview(filename,'archived-coursework');
    return preview.error ? [] : parseArchivedQuestions(preview.texts ?? []);
  } catch {
    return [];
  }
}
