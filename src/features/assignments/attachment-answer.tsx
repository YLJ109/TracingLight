'use client';

import { useState } from 'react';
import { Download, Eye, FileText, Upload, X } from 'lucide-react';
import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { apiFetch } from '@/lib/api-fetch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DocumentPreview } from '@/features/attachments/document-preview';

const privatePath=/^api\/assignment-attachments\/[1-9]\d*-[a-f0-9]{32}\.[a-z0-9]+$/;
const legacyGuide=/^\/?uploads\/(?!.*\.\.)[\w./-]+$/;
const attachmentDownload=(path:string,name:string)=>'/'+path+(privatePath.test(path)?'?name='+encodeURIComponent(name):'');

const fields=[
  ['experiment_name','实验名称'],
  ['materials','实验环境与器材'],
  ['purpose','实验目标'],
  ['steps','操作步骤'],
  ['data_record','数据与记录'],
  ['result_analysis','结果分析'],
  ['conclusion','结论与反思'],
] as const;

interface FileMeta { name:string;path:string;size:number;mime:string;kind?:'instructions'|'report-template' }
interface AttachmentValue { files:FileMeta[];template:Record<string,string> }

function fileList(value:unknown):FileMeta[] {
  return Array.isArray(value)?value.filter((file:FileMeta|null)=>typeof file?.path==='string'&&typeof file.name==='string'):[];
}

function readValue(raw:string):AttachmentValue {
  try {
    const data=JSON.parse(raw||'{}');
    return {
      files:fileList(data?.files),
      template:Object.fromEntries(Object.entries(data?.template??{}).filter((item):item is [string,string]=>typeof item[1]==='string')),
    };
  } catch {return {files:[],template:{}};}
}

function readOptions(value:unknown) {
  if (typeof value==='string') {
    try {value=JSON.parse(value);} catch {return null;}
  }
  return value&&typeof value==='object'?value as {template?:Record<string,string>;templateFiles?:unknown}:null;
}

export function getQuestionTemplate(q:{options:unknown}):Record<string,string>|null {
  const template=readOptions(q.options)?.template;
  return template&&Object.keys(template).length?template:null;
}

export function getQuestionTemplateFiles(q:{options:unknown}):FileMeta[] {
  return fileList(readOptions(q.options)?.templateFiles);
}

function FileList({files,allowGuide=false,remove}:{files:FileMeta[];allowGuide?:boolean;remove?:(index:number)=>void}) {
  const uiText=useUiText();
  const [open,setOpen]=useState<string>();
  if (!files.length) return null;
  return <ul className="divide-y">
    {files.map((file,i)=>{
      const path=file.path.replace(/^\/+/, '');
      const canOpen=privatePath.test(path)||(allowGuide&&legacyGuide.test(path));
      return <li key={file.path} className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 py-2.5">
          <FileText className="size-4 shrink-0 text-primary"/>
          <span className="min-w-0 basis-36 grow break-words text-sm font-medium">{file.name}</span>
          {canOpen?<div className="flex shrink-0 items-center gap-1">
            <Button type="button" variant="ghost" size="sm" aria-expanded={open===file.path} onClick={()=>setOpen(open===file.path?undefined:file.path)}><Eye/><UiLabel>{open===file.path?'收起':'预览'}</UiLabel></Button>
            <Button asChild variant="ghost" size="icon" className="size-8"><a href={attachmentDownload(path,file.name)} download={file.name} aria-label={uiText(file.kind==='report-template'?'下载 Word 模板':'下载原件')}><Download/></a></Button>
          </div>:<span className="text-xs text-muted-foreground"><UiLabel>旧附件需由管理员恢复</UiLabel></span>}
          {remove&&<Button type="button" variant="ghost" size="icon" className="size-8" aria-label={uiText('移除附件')} onClick={()=>remove(i)}><X/></Button>}
        </div>
        {canOpen&&open===file.path&&<div className="pb-3"><DocumentPreview path={path} name={file.name} embedded/></div>}
      </li>;
    })}
  </ul>;
}

export function AttachmentGuides({files}:{files:FileMeta[]}) {
  if (!files.length) return null;
  const hasTemplate=files.some(file=>file.kind==='report-template');
  return <section className="space-y-1 border-t pt-3">
    <h3 className="text-sm font-semibold"><UiLabel>实验材料</UiLabel></h3>
    {hasTemplate&&<p className="text-xs text-muted-foreground"><UiLabel>阅读指导书，下载 Word 模板填写后提交。</UiLabel></p>}
    <FileList files={files} allowGuide/>
  </section>;
}

export function AttachmentAnswerEditor({value,onChange,disabled,template,templateFiles=[],onUpload}:{
  value:string;onChange:(value:string)=>void;disabled:boolean;template:Record<string,string>|null;
  templateFiles?:FileMeta[];onUpload:(delta:number)=>void;
}) {
  const uiText=useUiText();
  const {files,template:filled}=readValue(value);
  const hasReportTemplate=templateFiles.some(file=>file.kind==='report-template');
  const [uploading,setUploading]=useState(false);
  const [error,setError]=useState('');
  const update=(next:FileMeta[],extra=filled)=>onChange(JSON.stringify({files:next,template:extra}));
  async function upload(input:HTMLInputElement) {
    const selected=Array.from(input.files??[]);
    input.value='';
    if (!selected.length||uploading) return;
    if (files.length+selected.length>5) {setError('最多上传 5 个附件，请先移除部分文件');return;}
    if (selected.some(file=>file.size===0||file.size>20*1024*1024)) {setError('请选择非空文件，每个文件最多 20 MB');return;}
    setUploading(true);setError('');onUpload(1);
    try {
      const body=new FormData();
      selected.forEach(file=>body.append('files',file));
      const res=await apiFetch('/api/student/assignments/upload',{method:'POST',body});
      const payload=await res.json();
      if (!res.ok||!payload.success) throw new Error(payload.error||'上传失败，请重试');
      update([...files,...fileList(payload.data)]);
    } catch (error) {setError(error instanceof Error?error.message:'上传失败，请重试');}
    finally {setUploading(false);onUpload(-1);}
  }

  return <div className="space-y-4">
    <AttachmentGuides files={templateFiles}/>
    <section className="space-y-3 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="text-sm font-semibold"><UiLabel>{hasReportTemplate?'上传完成的实验报告':'提交实验报告'}</UiLabel></h3>
          <p className="mt-1 text-xs text-muted-foreground"><UiLabel>{hasReportTemplate?'至少上传一份填写完成的 Word 或 PDF 报告，其他文件可作为补充材料。':'支持 PDF、Word、Excel 和补充附件，每个文件最多 20 MB。'}</UiLabel></p></div>
        <label className="relative inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-accent/40 px-3 text-sm font-medium text-primary focus-within:ring-2 focus-within:ring-ring">
          <Upload className="size-4"/><UiLabel>{uploading?'上传中…':'选择文件'}</UiLabel>
          <input type="file" className="sr-only" multiple disabled={uploading||disabled||files.length>=5} onChange={e=>void upload(e.currentTarget)}/>
        </label>
      </div>
      {error&&<p role="alert" className="text-sm text-destructive"><UiLabel>{error}</UiLabel></p>}
      <FileList files={files} remove={disabled||uploading?undefined:i=>update(files.filter((_,j)=>j!==i))}/>
      <p className="text-xs text-muted-foreground"><UiLabel>已添加</UiLabel> {files.length} / 5</p>
    </section>
    {template&&<details className="rounded-xl border bg-muted/30 p-3 sm:p-4">
      <summary className="cursor-pointer text-sm font-semibold"><UiLabel>填写报告摘要（选填）</UiLabel></summary>
      <div className="mt-3 space-y-3">{fields.map(([key,label])=>{
        const Field=key==='experiment_name'?Input:Textarea;
        return <label key={key} className="block space-y-1.5 text-sm"><UiLabel>{label}</UiLabel>
          <Field value={filled[key]??''} disabled={disabled||uploading} placeholder={uiText(template[key]||label)}
            onChange={e=>update(files,{...filled,[key]:e.target.value})}/></label>;
      })}</div>
    </details>}
  </div>;
}

export function AttachmentReadView({value,heading='提交的报告与附件'}:{value:string;heading?:string}) {
  const {files,template}=readValue(value);
  const entries=fields.filter(([key])=>template[key]?.trim());
  if (!files.length&&!entries.length) return <p className="text-sm text-muted-foreground"><UiLabel>未提交实验报告</UiLabel></p>;
  return <div className="space-y-3">
    {!!files.length&&<section className="space-y-2"><h3 className="text-sm font-semibold"><UiLabel>{heading}</UiLabel></h3><FileList files={files}/></section>}
    {!!entries.length&&<dl className="divide-y rounded-xl border bg-card px-4">
      {entries.map(([key,label])=><div key={key} className="space-y-1 py-3"><dt className="text-sm font-semibold"><UiLabel>{label}</UiLabel></dt>
        <dd className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{template[key]}</dd></div>)}
    </dl>}
  </div>;
}
