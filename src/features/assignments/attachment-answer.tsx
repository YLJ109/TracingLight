'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { Download, FileText, Upload, X } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

// ── 实验题/附件题：实验报告字段（学生作答端，可只填已完成的） ──
const ATTACH_TEMPLATE_FIELDS: Array<{ key: string; label: string; placeholder: string; multiline?: boolean }> = [
  { key: 'experiment_name', label: '实验名称', placeholder: '填写实验名称' },
  { key: 'materials', label: '实验材料及器材', placeholder: '列出使用的材料、器材与仪器', multiline: true },
  { key: 'purpose', label: '实验目的', placeholder: '说明要验证或探究的目标', multiline: true },
  { key: 'steps', label: '实验步骤', placeholder: '分步描述操作过程', multiline: true },
  { key: 'data_record', label: '数据记录', placeholder: '记录观测到的数据', multiline: true },
  { key: 'result_analysis', label: '结果与分析', placeholder: '对数据进行处理与误差分析', multiline: true },
  { key: 'conclusion', label: '实验结论', placeholder: '写出最终结论', multiline: true },
];

interface AttachFileMeta { name: string; path: string; size: number; mime: string; }

// 解析学生作答 JSON：{ files: [...], template: {...} }
function parseAttachmentAnswer(raw: string): { files: AttachFileMeta[]; template: Record<string, string> } {
  try {
    const o = JSON.parse(raw || '{}');
    return {
      files: Array.isArray(o.files) ? o.files.filter((file: AttachFileMeta | null) =>
        typeof file?.path === 'string' && typeof file.name === 'string') : [],
      template: (o.template && typeof o.template === 'object') ? o.template : {},
    };
  } catch {
    return { files: [], template: {} };
  }
}

// 读取题目 options 中的实验模板（options = { template: {...} }）
export function getQuestionTemplate(q: { options: unknown }): Record<string, string> | null {
  let opts: unknown = q.options;
  if (typeof opts === 'string') { try { opts = JSON.parse(opts); } catch { opts = null; } }
  if (opts && typeof opts === 'object') {
    const t = (opts as { template?: Record<string, string> } | null)?.template;
    if (t && typeof t === 'object') return t;
  }
  return null;
}

function formatSize(n?: number): string {
  if (n == null) return '';
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + 'MB';
  if (n >= 1024) return Math.round(n / 1024) + 'KB';
  return n + 'B';
}

// 附件题作答编辑器：文件选择 + 已选列表（可移除）+ 实验模板字段（有模板时显示）
export function AttachmentAnswerEditor({ value, onChange, disabled, template, onUpload }: {
  onUpload: (delta: number) => void;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
  template: Record<string, string> | null;
}) {
  const uiText=useUiText();
  const [uploading, setUploading] = useState(false);
  const { files, template: tpl } = parseAttachmentAnswer(value);
  const setVal = (filesArr: AttachFileMeta[], t: Record<string, string>) =>
    onChange(JSON.stringify({ files: filesArr, template: t }));

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputFiles = Array.from(e.target.files || []);
    e.target.value = '';
    if (inputFiles.length === 0) return;
    if (files.length + inputFiles.length > 5) { alert(localMessage('一次最多上传 5 个附件，请先移除部分文件')); return; }
    setUploading(true);
    onUpload(1);
    try {
      const fd = new FormData();
      inputFiles.forEach((f) => fd.append('files', f));
      const res = await apiFetch('/api/student/assignments/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (json.success) setVal([...files, ...json.data], tpl);
      else alert(localMessage('上传失败：' + (json.error || '未知错误')));
    } catch {
      alert(localMessage('上传请求失败，请稍后重试'));
    } finally {
      setUploading(false);
      onUpload(-1);
    }
  };

  return (
    <div className="mb-3 space-y-3">
      <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-indigo-300 bg-indigo-50/40 p-3">
        <label className="flex items-center gap-2 text-sm cursor-pointer text-slate-600 hover:text-indigo-700">
          <Upload className="w-4 h-4" />
          <span><UiLabel>{uploading ? '上传中...' : '选择附件（docx/xlsx/pptx/pdf/zip/图片/文本/代码，≤20MB，最多5个）'}</UiLabel></span>
          <input
            type="file"
            multiple
            className="hidden"
            accept=".docx,.doc,.xlsx,.xls,.pptx,.ppt,.pdf,.zip,.rar,.7z,.tar,.gz,.png,.jpg,.jpeg,.gif,.webp,.txt,.md,.csv,.json,.xml,.html,.log,.c,.cpp,.py,.java,.js,.ts,.tsx,.sql"
            onChange={handleFiles}
            disabled={uploading || disabled}
          />
        </label>
        <span className="text-xs text-slate-400 shrink-0">{files.length}/5</span>
      </div>

      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((f, i) => (
            <li key={i} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm">
              <FileText className="w-4 h-4 text-indigo-500 shrink-0" />
              <span className="truncate flex-1">{f.name}</span>
              <span className="text-xs text-slate-400 shrink-0">{formatSize(f.size)}</span>
              {!disabled && !uploading && (
                <button type="button" onClick={() => setVal(files.filter((_, j) => j !== i), tpl)} className="text-slate-400 hover:text-red-500 shrink-0" title={uiText("移除")}>
                  <X className="w-4 h-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {template && (
        <div className="space-y-2 rounded-lg border border-indigo-100 bg-slate-50/60 p-3">
          <p className="text-xs font-medium text-indigo-700"><UiLabel>实验报告填写（可只填已完成的）</UiLabel></p>
          {ATTACH_TEMPLATE_FIELDS.map((f) => {
            const Com = f.multiline ? Textarea : Input;
            return (
              <div key={f.key}>
                <p className="text-xs text-slate-500 mb-1"><UiLabel>{f.label}</UiLabel></p>
                <Com aria-label={uiText(f.label)}
                  rows={f.multiline ? 2 : undefined}
                  value={tpl[f.key] || ''}
                  disabled={disabled || uploading}
                  onChange={(e: { target: { value: string } }) => setVal(files, { ...tpl, [f.key]: e.target.value })}
                  placeholder={uiText((template[f.key] || '').trim() ? template[f.key] : f.placeholder)}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// 附件题作答只读视图（已提交/已批改时展示文件下载 + 实验报告字段）
export function AttachmentReadView({ value }: { value: string }) {
  const uiText=useUiText();
  const { files, template } = parseAttachmentAnswer(value);
  const filled = ATTACH_TEMPLATE_FIELDS.filter((f) => (template[f.key] || '').trim());
  if (files.length === 0 && filled.length === 0) {
    return <p className="text-sm text-slate-400 italic"><UiLabel>未提交附件或实验报告</UiLabel></p>;
  }
  return (
    <div className="mb-3 space-y-2">
      {files.length > 0 && (
        <div>
          <p className="text-xs font-medium text-slate-500 mb-1"><UiLabel>上传附件（</UiLabel>{files.length}）</p>
          <ul className="space-y-1">
            {files.map((f, i) => (
              <li key={i} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm">
                <FileText className="w-4 h-4 text-indigo-500 shrink-0" />
                <span className="truncate flex-1" title={f.name}>{f.name}</span>
                <span className="text-xs text-slate-400 shrink-0">{formatSize(f.size)}</span>
                {/^api\/assignment-attachments\/[1-9]\d*-[a-f0-9]{32}\.[a-z0-9]+$/.test(f.path)
                  ? <a href={`/${f.path}`} download className="text-slate-400 hover:text-indigo-600 shrink-0" aria-label={uiText("下载")} title={uiText("下载")}>
                    <Download className="w-4 h-4" />
                  </a>
                  : <span className="text-xs text-muted-foreground"><UiLabel>旧附件需由管理员恢复</UiLabel></span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {filled.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
          {filled.map((f) => (
            <p key={f.key} className="text-sm"><span className="text-slate-500"><UiLabel>{f.label}</UiLabel>：</span><span className="whitespace-pre-wrap text-slate-700">{template[f.key]}</span></p>
          ))}
        </div>
      )}
    </div>
  );
}

