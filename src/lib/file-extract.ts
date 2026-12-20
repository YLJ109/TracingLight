import { readFile, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import { assignmentAttachmentFile, assignmentAttachmentOwner, attachmentPathPrefix } from './assignment-attachments';

export type DocumentBlock = { heading?: string; text?: string; rows?: string[][] };
export type DocumentPreviewData = {
  texts?: string[];
  blocks?: DocumentBlock[];
  slides?: { index: number; texts: string[] }[];
  sheets?: { index: number; rows: { address: string; value: string }[][] }[];
  error?: string;
};

const safeText = /^\.(?:txt|md|csv|json|xml|html?|log|c|cpp|cc|h|hpp|py|java|[cm]?js|tsx?|jsx|sql|sh|php|go|rs|rb|css|ya?ml)$/;
const officeTypes = new Set(['.docx', '.pptx', '.xlsx']);
const textLimit = 30000;
const fileLimit = 20 * 1024 * 1024;

function officePreview(bytes: Buffer, kind: string): Promise<DocumentPreviewData> {
  const local = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
  const python = existsSync(local) ? local : process.platform === 'win32' ? 'python' : 'python3';
  return new Promise((resolve, reject) => {
    const child = execFile(python, ['-I', '-B', 'services/documents/document_preview.py', kind], {
      windowsHide: true, timeout: 15000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8',
    }, (error, stdout) => {
      if (error) return reject(error);
      try { resolve(JSON.parse(stdout) as DocumentPreviewData); } catch (error) { reject(error); }
    });
    child.stdin?.once('error', reject);
    child.stdin?.end(bytes);
  });
}

export async function readDocumentPreview(filename: string, purpose?:'archived-coursework'): Promise<DocumentPreviewData> {
  if ((await stat(filename)).size > fileLimit) throw new Error('附件过大');
  const ext = extname(filename).toLowerCase();
  const bytes = await readFile(filename);
  if (officeTypes.has(ext)) return officePreview(bytes, ext==='.docx' && purpose==='archived-coursework' ? 'docx-coursework' : ext.slice(1));
  if (ext === '.pdf') {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: new Uint8Array(bytes), stopAtErrors: true });
    try {
      const parsed = await parser.getText({ first: 40 });
      let remaining = textLimit;
      const blocks: DocumentBlock[] = [];
      for (const page of parsed.pages) {
        if (remaining <= 0) break;
        const text = page.text.trim().slice(0, remaining);
        if (!text) continue;
        blocks.push({ heading: '第 ' + page.num + ' 页' }, { text });
        remaining -= text.length;
      }
      return { blocks };
    } finally {
      await parser.destroy();
    }
  }
  return { blocks: safeText.test(ext) ? [{ text: bytes.toString('utf8').slice(0, textLimit) }] : [] };
}

export async function extractFilesText(files: Array<{ path?: string }>, ownerId?: number): Promise<string> {
  const parts: string[] = [];
  for (const [index, file] of files.entries()) {
    const path = file.path ?? '';
    if (!ownerId || !path.startsWith(attachmentPathPrefix)) continue;
    const id = path.slice(attachmentPathPrefix.length);
    if (assignmentAttachmentOwner(id) !== ownerId) continue;
    const absolute = assignmentAttachmentFile(id);
    if (!absolute) continue;
    try {
      const document = await readDocumentPreview(absolute);
      const text = [
        ...(document.blocks?.flatMap(block => block.rows?.map(row => row.join(' | ')) ??
          [block.heading ?? block.text ?? '']) ?? []),
        ...(document.slides?.flatMap(slide => slide.texts) ?? []),
        ...(document.sheets?.flatMap(sheet => sheet.rows.map(row => row.map(cell=>cell.address+' '+cell.value).join(' | '))) ?? []),
      ].join('\n').trim().slice(0, textLimit);
      if (text) parts.push('【附件 '+(index+1)+'】\n'+text);
    } catch {
      // An unreadable attachment supplies no grading evidence.
    }
  }
  return parts.join('\n\n');
}
