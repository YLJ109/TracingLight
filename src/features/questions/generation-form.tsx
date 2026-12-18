import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { Check,ImagePlus,Loader2,Minus,Plus,SlidersHorizontal,Sparkles,X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { Button } from '@/components/ui/button';
import { ChoiceField } from '@/components/ui/workspace';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { choices,difficulties,questionTypes,type Catalog } from './questions';
import type { Generation } from './use-generation';

interface Props extends Catalog {
  generation:Generation;
  onCreate:(topic:Catalog['knowledgePoints'][number])=>void;
  creating:boolean;
  setCreating:(v:boolean)=>void;
}

export function GenerationForm({courses,knowledgePoints,onCreate,generation,creating,setCreating}:Props) {
  const uiText=useUiText();
  const {config,setConfig,changeScope,generating,saving,items,generate,cancel}=generation;
  const {course,topic,prompt,count,type,difficulty}=config;
  const [adding,setAdding]=useState(false);
  const [name,setName]=useState('');
  const [reading,setReading]=useState(false);
  const busy=generating||saving||creating||reading;
  const change=(patch:Partial<typeof config>)=>setConfig(prev=>({...prev,...patch}));
  const step=(by:number)=>change({count:String(Math.min(20,Math.max(1,Math.trunc(+count)+by)))});

  async function create(){
    if(!name.trim()||!course||busy)return;
    setCreating(true);
    try {
      const res=await apiFetch('/api/teacher/knowledge-points',{
        method:'POST',body:JSON.stringify({course_id:+course,name:name.trim()}),
      });
      const result=await res.json();
      if(!res.ok||!result.success)return toast.error(localMessage(result.error||'知识点创建失败'));
      onCreate(result.data);
      setAdding(false);
      setName('');
      toast.success(localMessage('知识点已创建'));
      changeScope(course,String(result.data.id));
    }catch{toast.error(localMessage('创建失败，请检查网络'));}
    finally{setCreating(false);}
  }

  async function upload(file:File){
    if(file.size>4*1024*1024)return toast.error(localMessage('图片不能超过 4 MB'));
    setReading(true);
    try {
      const image=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result));
        reader.onerror=reject;
        reader.readAsDataURL(file);
      });
      const res=await apiFetch('/api/ai/image-ocr',{method:'POST',body:JSON.stringify({image})});
      const result=await res.json();
      if(!res.ok||!result.success||!result.data?.text)return toast.error(localMessage(result.error||'图片识别失败'));
      const text=[prompt,result.data.text.trim()].filter(Boolean).join('\n\n');
      if(text.length>2000)return toast.error(localMessage('识别后超过 2000 字，请缩小图片内容后重试'));
      change({prompt:text});
      toast.success(localMessage('图片内容已填入出题要求'));
    }catch{toast.error(localMessage('图片处理失败，请重试'));}
    finally{setReading(false);}
  }

  return <section className="min-w-0 rounded-xl border bg-card shadow-xs">
    <h2 className="flex h-14 items-center gap-2 border-b px-4 font-semibold">
      <SlidersHorizontal className="size-4 text-primary"/><UiLabel>出题配置</UiLabel>
    </h2>
    <fieldset disabled={busy} className="grid min-w-0 gap-4 p-4 text-sm sm:grid-cols-2 lg:grid-cols-1">
      <div className="min-w-0 space-y-2">
        <p className="font-medium"><UiLabel>课程</UiLabel></p>
        <ChoiceField label={uiText("选择课程")} className="w-full" disabled={busy} value={course} options={choices(courses)}
          onChange={value=>{setAdding(false);setName('');changeScope(value,'');}}/>
      </div>
      <div className="min-w-0 space-y-2">
        <div className="flex items-center justify-between">
          <p className="font-medium"><UiLabel>知识点</UiLabel></p>
          {course&&!adding&&<button className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            onClick={()=>setAdding(true)}><Plus className="size-3.5"/><UiLabel>新建知识点</UiLabel></button>}
        </div>
        {adding?<div className="flex gap-1">
          <Input autoFocus aria-label={uiText("新知识点名称")} placeholder={uiText("输入知识点名称")} value={name}
            onChange={e=>setName(e.target.value)} onKeyDown={e=>{
              if(e.key==='Enter'&&!e.nativeEvent.isComposing)void create();
              if(e.key==='Escape')setAdding(false);
            }}/>
          <Button size="icon" aria-label={uiText("确定新建知识点")} onClick={create} disabled={!name.trim()||busy}><Check/></Button>
          <Button variant="outline" size="icon" aria-label={uiText("取消新建")} onClick={()=>setAdding(false)}><X/></Button>
        </div>:<ChoiceField className="w-full" label={uiText(!course?'请先选择课程':knowledgePoints.length?'选择知识点':'暂无知识点')}
          value={topic} options={choices(knowledgePoints)} disabled={busy||!knowledgePoints.length} onChange={value=>changeScope(course,value)}/>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2"><p className="font-medium"><UiLabel>题型</UiLabel></p>
          <ChoiceField label={uiText("题型")} value={type} disabled={busy} options={questionTypes.filter(o=>!['essay','attachment'].includes(o.value))}
            onChange={type=>change({type})} className="w-full"/>
        </div>
        <div className="space-y-2"><p className="font-medium"><UiLabel>生成数量</UiLabel> <span className="text-xs text-muted-foreground">1–20</span></p>
          <div className="flex h-9 items-center overflow-hidden rounded-lg border">
            <Button variant="ghost" size="icon" aria-label={uiText("减少题量")} disabled={+count<=1} onClick={()=>step(-1)}><Minus/></Button>
            <input className="min-w-0 flex-1 bg-transparent text-center tabular-nums" aria-label={uiText("生成数量")} inputMode="numeric"
              value={count} onChange={e=>{if(/^\d{0,2}$/.test(e.target.value))change({count:e.target.value});}} onBlur={()=>step(0)}/>
            <Button variant="ghost" size="icon" aria-label={uiText("增加题量")} disabled={+count>=20} onClick={()=>step(1)}><Plus/></Button>
          </div>
        </div>
      </div>
      <div className="space-y-2">
        <p className="font-medium"><UiLabel>难度</UiLabel></p>
        <SegmentedControl label={uiText("难度")} options={difficulties} value={difficulty} onChange={difficulty=>change({difficulty})} className="w-full"/>
      </div>
      <div className="space-y-2 sm:col-span-2 lg:col-auto">
        <div className="flex items-center justify-between gap-2">
          <label className="font-medium" htmlFor="custom-prompt"><UiLabel>出题要求</UiLabel> <span className="text-xs font-normal text-muted-foreground"><UiLabel>选填</UiLabel></span></label>
          <label className="inline-flex cursor-pointer items-center gap-1 text-xs text-primary focus-within:ring-2">
            <ImagePlus className="size-3.5"/><UiLabel>{reading?'识别中…':'图片出题'}</UiLabel>
            <input type="file" accept="image/*" className="sr-only" onChange={e=>{
              const file=e.target.files?.[0];e.target.value='';if(file)void upload(file);
            }}/>
          </label>
        </div>
        <div className="relative">
          <Textarea id="custom-prompt" placeholder={uiText("例如，结合课堂实例，考查代码执行结果。")} className="min-h-24 max-h-48 pb-7"
            value={prompt} maxLength={2000} onChange={e=>change({prompt:e.target.value})}/>
          <span className="pointer-events-none absolute bottom-2 right-3 text-xs tabular-nums text-muted-foreground">{prompt.length} / 2000</span>
        </div>
      </div>
    </fieldset>
    <footer className="px-4 pb-4">
      {generating?<Button className="w-full" variant="outline" onClick={cancel}><Loader2 className="animate-spin"/><UiLabel>停止生成</UiLabel></Button>:
        <Button className="w-full" disabled={!topic||busy||adding} onClick={generate}><Sparkles/><UiLabel>{items.length?'重新生成':'生成题目'}</UiLabel></Button>}
    </footer>
  </section>;
}
