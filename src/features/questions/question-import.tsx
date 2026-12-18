'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useEffect, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ChoiceField } from '@/components/ui/workspace';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api-fetch';
import { choices, type Catalog } from './questions';

const endpoint = '/api/teacher/questions/import';
interface Preview {
  digest:string;
  invalid:number;
  rows:{line:number; content:string; issue?:string; point?:string; value?:{
    answer:string; analysis:string; default_score:number; options?:Record<string,string>;
  }}[];
}

export function QuestionImport({courses,knowledgePoints,course,point,onImported}:Catalog & {
  course:string; point:string; onImported:(courseId:string)=>void;
}) {
  const [open,setOpen] = useState(false);
  return <>
    <Button variant="outline" size="sm" className="ml-auto max-md:h-11" onClick={()=>setOpen(true)}><Upload/><UiLabel>批量导入</UiLabel></Button>
    {open && <ImportDialog courses={courses} knowledgePoints={knowledgePoints} initialCourse={course}
      initialPoint={point} close={()=>setOpen(false)} onImported={onImported}/>}
  </>;
}

function ImportDialog({courses,knowledgePoints,initialCourse,initialPoint,close,onImported}:Catalog & {
  initialCourse:string; initialPoint:string; close:()=>void; onImported:(courseId:string)=>void;
}) {
  const uiText=useUiText();
  const [course,setCourse] = useState(initialCourse);
  const [point,setPoint] = useState(initialPoint);
  const [file,setFile] = useState<File>();
  const [preview,setPreview] = useState<Preview>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const pending = useRef<AbortController|null>(null);
  const points = knowledgePoints.filter(p=>String(p.course_id)===course);
  useEffect(()=>()=>pending.current?.abort(),[]);
  function reset() { setError(''); setPreview(undefined); }

  async function run(commit:boolean) {
    if (!course || !point || !file || pending.current || (commit && (!preview || preview.invalid))) return;
    const format = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['xlsx','docx'].includes(format) || file.size>2*1024*1024)
      return setError('请选择 2 MiB 以内的 .xlsx 或 .docx 文件');
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const params = new URLSearchParams({course_id:course,point_id:point,format});
      const headers = new Headers({'Content-Type':'application/octet-stream'});
      if (commit && preview) headers.set('X-Import-Preview',preview.digest);
      const response=await apiFetch(endpoint+'?'+params,{method:'POST',body:file,headers,
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
      const result=await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setPreview(undefined);
        return setError(result.error || '导入失败');
      }
      if (!commit) return setPreview(result);
      close();
      toast.success(localMessage('已导入 '+result.count+' 道题'));
      onImported(course);
    } catch {
      if (!controller.signal.aborted) setError(commit?'结果未确认，请刷新题库核对':'读取失败，请重试');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      pending.current=null;
    }
  }
  return <Dialog open onOpenChange={value=>{if (!value && !busy) close();}}>
    <DialogContent showCloseButton={!busy} aria-describedby={undefined}
      className="flex max-h-[90dvh] min-w-0 flex-col overflow-hidden p-4 sm:max-w-2xl sm:p-6">
      <DialogTitle><UiLabel>批量导入题目</UiLabel></DialogTitle>
      <div className="min-h-0 space-y-3 overflow-auto px-1 py-1 text-sm">
        <div className="flex flex-wrap gap-2">
          {['xlsx','docx'].map(kind=><Button key={kind} variant="outline" size="sm" className="max-md:h-11" asChild>
            <a href={endpoint+'?format='+kind} download><Download/><UiLabel>{kind==='xlsx'?'Excel 模板':'Word 模板'}</UiLabel></a>
          </Button>)}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground"><UiLabel>每批一张表，最多 200 题、2 MiB。首行保留模板列名，选项按顺序用 | 分隔，多选答案如 AC，判断题填写正确或错误。知识点留空时使用默认值。</UiLabel></p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid min-w-0 gap-1"><UiLabel>目标课程</UiLabel>
            <ChoiceField label={uiText("目标课程")} className="w-full max-md:h-11" disabled={busy} options={choices(courses)}
              value={course} onChange={value=>{reset();setCourse(value);setPoint('');}}/>
          </div>
          <div className="grid min-w-0 gap-1"><UiLabel>默认知识点</UiLabel>
            <ChoiceField label={uiText("默认知识点")} className="w-full max-md:h-11" disabled={busy || !points.length}
              options={choices(points)} value={point} onChange={value=>{reset();setPoint(value);}}/>
          </div>
        </div>
        {!!course && !points.length && <p><UiLabel>请先为此课程添加知识点。</UiLabel></p>}
        <input aria-label={uiText("题目文件")} className="w-full cursor-pointer truncate rounded-lg border text-xs file:mr-3 file:bg-muted file:px-3 file:py-3 file:text-sm"
          type="file" accept=".docx,.xlsx" disabled={busy} onChange={e=>{reset();setFile(e.target.files?.[0]);}}/>
        {preview && <>
          <p role="status"><UiLabel>共</UiLabel> {preview.rows.length} <UiLabel>题 ·</UiLabel> <UiLabel>{preview.invalid?'有 '+preview.invalid+' 行需修正，请修改文件后重新选择':'全部通过，可展开核对答案'}</UiLabel></p>
          <ol className="divide-y rounded-lg border">
            {preview.rows.map(row=><li key={row.line} className="space-y-1 px-3 py-2 [overflow-wrap:anywhere]">
              <div className="text-xs text-muted-foreground"><UiLabel>第</UiLabel> {row.line} <UiLabel>行 ·</UiLabel> <UiLabel>{row.point || '待核对'}</UiLabel></div>
              {row.issue ? <p className="text-destructive">{row.issue} {row.content.slice(0,100)}</p> :
                row.value && <details>
                  <summary className="cursor-pointer font-medium">{row.content}</summary>
                  {Object.entries(row.value.options ?? {}).map(([key,value])=><p key={key}>{key}. {value}</p>)}
                  <p className="mt-1 text-primary">{row.value.default_score} <UiLabel>分 · 答案</UiLabel> {row.value.answer || <UiLabel>无</UiLabel>}</p>
                  {row.value.analysis && <p className="text-muted-foreground">{row.value.analysis}</p>}
                </details>}
            </li>)}
          </ol>
        </>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive"><UiLabel>{error}</UiLabel></p>}
      <DialogFooter className="max-md:[&_button]:h-11">
        <Button disabled={busy} variant="outline" onClick={close}><UiLabel>取消</UiLabel></Button>
        <Button disabled={!course||!point||!file||busy} variant={preview?'outline':'default'} onClick={()=>run(false)}><UiLabel>预览校验</UiLabel></Button>
        {preview && <Button disabled={!!preview.invalid||busy} onClick={()=>run(true)}><UiLabel>确认导入</UiLabel></Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
