import { resolve } from 'node:path';

const privateId = /^([1-9][0-9]*)-[a-f0-9]{32}\.[a-z0-9]+$/;
export const attachmentPathPrefix = 'api/assignment-attachments/';

export function assignmentAttachmentOwner(file: string): number | null {
  const owner = privateId.exec(file)?.[1];
  const id = Number(owner);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function assignmentAttachmentFile(file: string): string | null {
  if (!assignmentAttachmentOwner(file)) return null;
  return resolve(process.env.ASSIGNMENT_ATTACHMENT_DIR || 'data/assignment-attachments', file);
}

export function attachmentReferenceMatches(raw: string | null, file: string) {
  try {
    const data = JSON.parse(raw || '{}');
    return Array.isArray(data?.files) && data.files.some((item: {path?: string} | null) =>
      item?.path === attachmentPathPrefix + file);
  } catch { return false; }
}
