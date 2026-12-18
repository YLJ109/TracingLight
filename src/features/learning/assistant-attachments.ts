export interface Attach {
  type: 'image' | 'file';
  name: string;
  size?: number;
  dataUrl?: string; // 图片
  text?: string; // 文本文件内容（仅发送时传）
}

// 附件类型/大小白名单（前端主校验，后端仍有防护）
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const TEXT_EXT = ['txt', 'md', 'markdown', 'json', 'csv', 'log', 'yml', 'yaml', 'xml', 'sql', 'py', 'js', 'ts', 'jsx', 'tsx', 'java', 'c', 'cpp', 'h', 'hpp', 'css', 'html', 'htm', 'sh', 'bash', 'go', 'rs', 'php', 'rb', 'toml', 'ini'];
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_FILE_BYTES = 512 * 1024;
export const MAX_PENDING = 2;

function extOf(name: string): string {
  const s = name.split('.');
  return s.length > 1 ? (s.pop() || '').toLowerCase() : '';
}
function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
export function parseAttach(json: string): Attach | null {
  try {
    const a = JSON.parse(json);
    if (a && (a.type === 'image' || a.type === 'file')) return a as Attach;
    return null;
  } catch { return null; }
}


export async function readAttachment(file: File):Promise<Attach> {
  const {name,size}=file;
  const ext=extOf(name);
  if (IMAGE_EXT.includes(ext)) {
    if(size>MAX_IMAGE_BYTES) throw new Error(name+' 超过 3MB，请压缩后重试');
    return {type:'image',name,size,dataUrl:await readAsDataURL(file)};
  }
  if (TEXT_EXT.includes(ext) || file.type.startsWith('text/')) {
    if(size>MAX_FILE_BYTES) throw new Error(name+' 超过 512KB，请缩小文件后重试');
    return {type:'file',name,size,text:await file.text()};
  }
  throw new Error('不支持该格式，请上传图片或文本文件');
}
