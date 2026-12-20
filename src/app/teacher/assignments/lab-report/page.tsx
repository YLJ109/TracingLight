'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { FilePlus, Upload } from 'lucide-react';
import { BackButton } from '@/components/ui/back-button';
import { AsyncState } from '@/components/ui/async-state';
import { CourseContext } from '@/components/course-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { PageFrame } from '@/components/ui/workspace';
import { DocumentPreview } from '@/features/attachments/document-preview';
import { loadQuestionBank } from '@/features/assignments/question-bank';
import { apiFetch } from '@/lib/api-fetch';

const materials=[
  {key:'guide',title:'实验指导书',ext:'.pdf',help:'提供实验原理、操作步骤、结果要求和评分标准。'},
  {key:'reportTemplate',title:'实验报告模板',ext:'.docx',help:'上传空白可编辑模板，供学生下载填写。'},
] as const;
type MaterialKey=typeof materials[number]['key'];
type LabFile={path:string;name:string};

export default function LabReportPage() {
  return <CourseContext view={LabReportForm}/>;
}

function LabReportForm({initialCourse:initial}:{initialCourse:string}) {
  const router=useRouter();
  const [bank,setBank]=useState<Awaited<ReturnType<typeof loadQuestionBank>>>();
  const [loadingError,setLoadingError]=useState(false);
  const [retry,setRetry]=useState(0);
  const [course,setCourse]=useState(initial);
  const [files,setFiles]=useState<Partial<Record<MaterialKey,LabFile>>>({});
  const [preview,setPreview]=useState<MaterialKey>();
  const [busy,setBusy]=useState<MaterialKey|'publish'|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const request=new AbortController();
    loadQuestionBank(request.signal).then(setBank).catch(()=>{if(!request.signal.aborted)setLoadingError(true);});
    return ()=>request.abort();
  },[retry]);

  async function upload(key:MaterialKey,file: File) {
    const item=materials.find(item=>item.key===key)!;
    if(!file.name.toLowerCase().endsWith(item.ext)){setError('请选择 '+item.ext+' 文件');return;}
    setBusy(key);
    setError('');
    try {
      const body=new FormData();
      body.append('files',file);
      const res=await apiFetch('/api/student/assignments/upload',{method:'POST',body});
      const result=await res.json();
      if(!res.ok||!result.data?.[0]) throw new Error(result.error||'上传失败');
      setFiles(current=>({...current,[key]:result.data[0]}));
      setPreview(undefined);
    } catch (error) {
      setError(error instanceof Error?error.message:'上传失败，请重试');
    } finally {setBusy(null);}
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const {guide,reportTemplate}=files;
    if (!guide||!reportTemplate) {setError('请分别上传 PDF 实验指导书和 Word 报告模板');return;}
    const fields=new FormData(event.currentTarget);
    setBusy('publish');
    setError('');
    try {
      const response=await apiFetch('/api/teacher/assignments/lab-report',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
          course_id:Number(course),knowledge_point_id:Number(fields.get('point')),title:fields.get('title'),
          instructions:fields.get('instructions'),rubric:fields.get('rubric'),score:Number(fields.get('score')),
          opens:new Date(String(fields.get('opens'))).toISOString(),closes:new Date(String(fields.get('closes'))).toISOString(),
          guide:{name:guide.name,path:guide.path},
          reportTemplate:{name:reportTemplate.name,path:reportTemplate.path},
        }),
      });
      const result=await response.json();
      if(!response.ok) throw new Error(result.error||'发布失败');
      router.push('/teacher/assignments/'+result.data.id);
    } catch (error) {
      setError(error instanceof Error?error.message:'未能确认发布结果，请检查网络后重试');
    } finally {setBusy(null);}
  }

  if (loadingError) return <AsyncState state="error" error="课程资料加载失败" onRetry={()=>{setLoadingError(false);setRetry(n=>n+1);}}/>;
  if (!bank) return <AsyncState state="loading"/>;
  const points=bank.knowledgePoints.filter(p=>String(p.course_id)===course);
  const select='h-10 w-full rounded-md border bg-background px-3 text-sm';
  return <PageFrame className="space-y-5">
    <header className="flex items-center gap-3"><BackButton to="/teacher/assignments"/><div>
      <h1 className="text-xl font-semibold">发布实验报告</h1><p className="mt-1 text-sm text-muted-foreground">学生先阅读指导书，再下载模板填写，最后提交完成的报告。</p>
    </div></header>
    <form onSubmit={publish} className="space-y-4">
      <section className="surface-card space-y-4 p-4 sm:p-5">
        <h2 className="font-semibold">实验任务</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm"><span>课程</span><select required value={course} onChange={e=>setCourse(e.target.value)} className={select}>
            <option value="">选择课程</option>{bank.courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <label className="space-y-1.5 text-sm"><span>关联知识点</span><select required key={course} name="point" className={select}>
            <option value="">{course&&!points.length?'本课暂无知识点，请先添加':'选择知识点'}</option>{points.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
        </div>
        <label className="block space-y-1.5 text-sm"><span>实验名称</span><Input name="title" required maxLength={150} placeholder="例如：实验四 · 卷积神经网络图像分类"/></label>
        <label className="block space-y-1.5 text-sm"><span>任务与交付要求</span><Textarea name="instructions" required maxLength={8000} rows={5} placeholder="写清实验目标、关键步骤、需提交的输出和结果分析。"/></label>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {materials.map(item=>{
            const file=files[item.key];
            return <section key={item.key} className="min-w-0 space-y-3 rounded-xl border bg-muted/30 p-4">
              <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{item.title}</h3><span className="text-xs font-medium text-muted-foreground">{item.ext.slice(1).toUpperCase()}</span></div>
              <p className="text-sm text-muted-foreground">{item.help}</p>
              {file&&<p className="break-all text-sm">{file.name}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border bg-card px-3 text-sm focus-within:ring-2 focus-within:ring-ring">
                  <Upload className="size-4"/>{busy===item.key?'上传中…':file?'更换文件':'上传'+item.title}
                  <input className="sr-only" type="file" accept={item.ext} disabled={!!busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(item.key,file);}}/>
                </label>
                {file&&<Button type="button" variant="ghost" size="sm" onClick={()=>setPreview(current=>current===item.key?undefined:item.key)}>{preview===item.key?'收起预览':'查看原件'}</Button>}
              </div>
            </section>;
          })}
        </div>
        {preview&&files[preview]&&<DocumentPreview {...files[preview]!}/>}
      </section>
      <section className="surface-card space-y-4 p-4 sm:p-5">
        <h2 className="font-semibold">评分与开放时间</h2>
        <label className="block space-y-1.5 text-sm"><span>评分标准</span><Textarea name="rubric" required maxLength={4000} rows={4} placeholder="例如：实验步骤 35 分，结果与数据 40 分，分析及结论 25 分。"/></label>
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_8rem]">
          <label className="space-y-1.5 text-sm"><span>开放时间</span><Input type="datetime-local" name="opens" required/></label>
          <label className="space-y-1.5 text-sm"><span>截止时间</span><Input type="datetime-local" name="closes" required/></label>
          <label className="space-y-1.5 text-sm"><span>满分</span><Input type="number" name="score" min={1} max={100} defaultValue={100} required/></label>
        </div>
      </section>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end"><Button disabled={!!busy} type="submit" className="max-md:min-h-11"><FilePlus/>{busy==='publish'?'发布中…':'发布实验报告'}</Button></div>
    </form>
  </PageFrame>;
}
