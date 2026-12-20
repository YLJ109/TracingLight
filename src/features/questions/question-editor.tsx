import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { toast } from 'sonner';
import { FileText, Loader2, Upload, X } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ChoiceField } from '@/components/ui/workspace';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { choices,difficulties,questionTypes,editorDraft,editorPayload,EXPERIMENT_TEMPLATE_FIELDS,isSubjective,
  type Catalog,type Question,type TemplateFileMeta } from './questions';

interface Props extends Catalog {
  question:Question|null;
  course:string;
  point:string;
  onClose:(saved:boolean)=>void;
}

export function QuestionEditor({question,course,point,courses,knowledgePoints,onClose}:Props) {
  const uiText=useUiText();
  const [draft,setDraft]=useState(()=>editorDraft(question,course,point));
  const [saving,setSaving]=useState(false);
  const [uploading,setUploading]=useState(false);
  const [error,setError]=useState('');
  const [addedPoints,setAddedPoints]=useState<typeof knowledgePoints>([]);
  const [pointQuery,setPointQuery]=useState('');
  const [addingPoint,setAddingPoint]=useState(false);

  async function uploadTemplates(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (!picked.length) return;
    if (draft.templateFiles.length + picked.length > 10) return setError('最多上传 10 个模板/参考文件');
    setUploading(true);
    setError('');
    try {
      const added: TemplateFileMeta[] = [];
      for (const file of picked) {
        const fd = new FormData();
        fd.append('files', file);
        const res = await apiFetch('/api/teacher/materials/upload', { method: 'POST', body: fd });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.error || '上传失败');
        added.push({ name: json.data.name, path: json.data.path, size: json.data.size, mime: json.data.mime });
      }
      change({ templateFiles: [...draft.templateFiles, ...added] });
      toast.success(localMessage('模板文件已上传'));
    } catch (err) {
      setError(err instanceof Error ? err.message : '模板上传失败');
    } finally {
      setUploading(false);
    }
  }
  const points=[...knowledgePoints,...addedPoints].filter(k=>String(k.course_id)===draft.course_id);
  const pointName=pointQuery.trim();
  const matchingPoints=points.filter(k=>String(k.id)===draft.knowledge_point_id ||
    k.name.toLocaleLowerCase().includes(pointName.toLocaleLowerCase()));
  const type=draft.question_type;
  const multi=type==='multi_choice';
  const limits=multi?['min_select','max_select'] as const:['min_chars','max_chars'] as const;
  const change=(patch:Partial<typeof draft>)=>{
    setError('');
    setDraft(prev=>({...prev,...patch}));
  };
  async function addPoint() {
    if (!draft.course_id || !pointName || addingPoint) return;
    setAddingPoint(true);
    setError('');
    try {
      const response=await apiFetch('/api/teacher/knowledge-points',{
        method:'POST',body:JSON.stringify({course_id:Number(draft.course_id),name:pointName}),
      });
      const result=await response.json();
      if (!response.ok || !result.success) return setError(result.error || '新增知识点失败');
      setAddedPoints(previous=>[...previous,result.data]);
      change({knowledge_point_id:String(result.data.id)});
      setPointQuery('');
    } catch {
      setError('新增知识点失败，请检查网络后重试');
    } finally {
      setAddingPoint(false);
    }
  }
  async function save() {
    if(saving||addingPoint)return;
    const payload=editorPayload(draft);
    if(!payload.course_id)return setError('请选择课程');
    if(!payload.knowledge_point_id)return setError('请选择知识点');
    if(!payload.content)return setError('请输入题目内容');
    if(!Number.isSafeInteger(payload.default_score)||payload.default_score<1)return setError('分值必须为正整数');
    if(type!=='attachment'&&!payload.answer)return setError('请输入答案');
    setSaving(true);
    try {
      const res=await apiFetch('/api/teacher/questions/bank',{
        method:question?'PUT':'POST',
        body:JSON.stringify(question?{...payload,id:question.id}:payload),
      });
      const result=await res.json();
      if(!res.ok||!result.success)return setError(result.error||'保存失败，请重试');
      toast.success(localMessage(question?'题目已更新':'题目已创建'));
      onClose(true);
    } catch {
      setError('未能确认保存结果，请检查网络和题库记录');
    } finally {
      setSaving(false);
    }
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!saving)onClose(false);}}>
    <DialogContent showCloseButton={!saving} aria-describedby={undefined}
      className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden rounded-xl bg-card p-0 sm:max-w-2xl">
      <DialogTitle className="border-b px-5 py-4 text-base"><UiLabel>{question?'编辑题目':'新增题目'}</UiLabel></DialogTitle>
      <div className="min-h-0 overflow-y-auto overscroll-contain" role="region" aria-label={uiText("题目编辑表单")}>
      <fieldset className="min-w-0 space-y-4 p-4 sm:p-5 [&_label]:block [&_label]:space-y-1.5 [&_label>span:first-child]:block [&_label]:text-sm [&_label]:font-medium" disabled={saving||addingPoint}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label><span><UiLabel>课程</UiLabel></span>
            <ChoiceField label={uiText("选择课程")} compact className="w-full" options={choices(courses)} value={draft.course_id}
              onChange={course_id=>{setPointQuery('');change({course_id,knowledge_point_id:''});}}/></label>
          <div className="min-w-0 space-y-1.5">
            <span className="block text-sm font-medium"><UiLabel>知识点</UiLabel></span>
            <ChoiceField label={uiText(draft.course_id?'选择知识点':'先选择课程')} compact className="w-full" disabled={!matchingPoints.length}
              options={choices(matchingPoints)} value={draft.knowledge_point_id} onChange={knowledge_point_id=>change({knowledge_point_id})}/>
            <div className="flex gap-2">
              <Input className="min-w-0" aria-label={uiText("搜索或输入知识点名称")} placeholder={uiText("搜索或输入知识点名称")}
                maxLength={50} disabled={!draft.course_id} value={pointQuery} onChange={e=>setPointQuery(e.target.value)}/>
              <Button type="button" variant="outline" onClick={addPoint}
                disabled={!draft.course_id||!pointName||points.some(k=>k.name===pointName)||addingPoint}>
                <UiLabel>{addingPoint?'添加中…':'添加'}</UiLabel>
              </Button>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-[1.2fr_1fr_1fr] gap-3">
          <label><span><UiLabel>题型</UiLabel></span>
            <ChoiceField label={uiText("题型")} compact options={questionTypes} value={type} className="w-full"
              onChange={question_type=>change({question_type})}/></label>
          <label><span><UiLabel>难度</UiLabel></span>
            <ChoiceField label={uiText("难度")} compact options={difficulties} value={draft.difficulty}
              onChange={difficulty=>change({difficulty})} className="w-full"/></label>
          <label><span><UiLabel>默认分值</UiLabel></span><Input type="number" min={1} value={draft.default_score}
            onChange={e=>change({default_score:e.target.value})}/></label>
        </div>
        <label><span><UiLabel>题目内容</UiLabel></span><Textarea maxLength={20000} value={draft.content} placeholder="输入题目内容..."
          onChange={e=>change({content:e.target.value})} className="max-h-44 font-normal"/></label>
        {(multi||type==='single_choice')&&<div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(draft.options).map(([key,text])=><label key={key} className="relative">
            <span className="absolute left-3 top-2 text-primary">{key}</span>
            <Input className="pl-9 font-normal" aria-label={uiText('选项 '+key)} value={text} placeholder={uiText('选项 '+key+' 内容')}
              onChange={e=>change({options:{...draft.options,[key]:e.target.value}})}/>
          </label>)}
        </div>}
        {(multi||isSubjective(type))&&<div className="grid grid-cols-2 gap-3">
          {limits.map((key,i)=><label key={key}>
            <span><UiLabel>{(multi?['最少选择项数','最多选择项数']:['最低字数','最高字数'])[i]}</UiLabel></span>
            <Input type="number" min={1} placeholder={uiText("不限")} value={draft[key]} onChange={e=>change({[key]:e.target.value})}/>
          </label>)}
        </div>}
        {type==='attachment'&&<section className="space-y-3 rounded-lg bg-muted/50 p-3">
          <h3 className="font-medium"><UiLabel>实验报告模板（选填）</UiLabel></h3>
          <p className="text-xs text-muted-foreground"><UiLabel>填写报告各栏提示，学生作答时可对照填写。</UiLabel></p>
          {EXPERIMENT_TEMPLATE_FIELDS.map(({key,label,placeholder,multiline})=>{
            const Field=multiline?Textarea:Input;
            return <label key={key}><span><UiLabel>{label}</UiLabel></span><Field placeholder={uiText(placeholder)} value={draft.template[key]??''}
              onChange={e=>change({template:{...draft.template,[key]:e.target.value}})}/></label>;
          })}
          <div className="space-y-2 border-t pt-3">
            <p className="text-xs font-medium"><UiLabel>模板 / 参考文件（选填，学生可预览下载）</UiLabel></p>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-indigo-300 bg-indigo-50/40 px-3 py-2 text-sm text-slate-600 hover:text-indigo-700">
              {uploading ? <Loader2 className="size-4 animate-spin"/> : <Upload className="size-4"/>}
              <span><UiLabel>{uploading ? '上传中…' : '上传 PDF / Word / PPT 等（单个≤20MB，最多10个）'}</UiLabel></span>
              <input type="file" multiple className="hidden"
                accept=".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.png,.jpg,.jpeg,.txt,.md,.zip"
                onChange={uploadTemplates} disabled={uploading || saving}/>
            </label>
            {draft.templateFiles.length > 0 && <ul className="space-y-1">
              {draft.templateFiles.map((f, i) => (
                <li key={i} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm">
                  <FileText className="size-4 shrink-0 text-indigo-500"/>
                  <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
                  <button type="button" onClick={() => change({ templateFiles: draft.templateFiles.filter((_, j) => j !== i) })}
                    className="text-slate-400 hover:text-red-500 shrink-0" title={uiText('移除')} aria-label={uiText('移除')}>
                    <X className="size-4"/>
                  </button>
                </li>
              ))}
            </ul>}
          </div>
        </section>}
        <label><span><UiLabel>{type==='attachment'?'评分要点（选填）':'答案'}</UiLabel></span>
          {isSubjective(type)||type==='attachment'?
            <Textarea value={draft.answer} onChange={e=>change({answer:e.target.value})} className="max-h-48 font-normal"/>:
            <Input value={draft.answer} placeholder={uiText(multi?'例如 ABC':type==='single_choice'?'例如 A':'输入参考答案')}
              onChange={e=>change({answer:e.target.value})}/>}
        </label>
        <label><span><UiLabel>解析（可选）</UiLabel></span><Textarea className="max-h-44 font-normal" placeholder="题目解析..."
          value={draft.analysis} onChange={e=>change({analysis:e.target.value})}/></label>
      </fieldset>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3">
        {error&&<p role="alert" className="mr-auto text-sm text-destructive"><UiLabel>{error}</UiLabel></p>}
        <Button variant="outline" disabled={saving} onClick={()=>onClose(false)}><UiLabel>取消</UiLabel></Button>
        <Button disabled={saving} onClick={save}><UiLabel>{saving?'保存中…':question?'保存修改':'创建题目'}</UiLabel></Button>
      </footer>
    </DialogContent>
  </Dialog>;
}
