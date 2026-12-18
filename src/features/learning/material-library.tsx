import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { FeatureIcon, type FeatureIconName } from '@/components/ui/feature-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChoiceField, Pager, SearchField } from '@/components/ui/workspace';

export interface MaterialReadable {
  id: number; course_id:number; course_name: string; title: string; type: string;
  duration_minutes?: number | null; knowledge_point_ids?: unknown;
  url?: string | null; content?: string | null; is_required?: boolean;
  behavior?: { progress?: number; is_completed?: boolean; watch_duration?: number; review_count?: number } | null;
}
export const TYPE_LABEL: Record<string, string> = { video: '视频', document: '文档', slide: '课件', pdf: 'PDF', link: '链接', quiz: '练习' };

export function materialIcon(type:string):FeatureIconName {
  switch (type) {
    case 'video': return 'video';
    case 'slide': return 'slides';
    case 'quiz': return 'practice';
    case 'link': return 'book';
    default: return 'document';
  }
}

export function MaterialLibrary({materials,openMaterial,initialCourse}:{
  materials:MaterialReadable[];
  openMaterial:(material:MaterialReadable)=>void;
  initialCourse:string;
}) {
  const uiText=useUiText();
  const [page,setPage]=useState(1);
  const [mQ,setMQ]=useState('');
  const [mType,setMType]=useState('all');
  const [course,setCourse]=useState(initialCourse || 'all');
  const courses=new Map(materials.map(m=>[String(m.course_id),m.course_name]));
  const keyword=mQ.trim().toLowerCase();
  const filtered=materials.filter(m=>(course==='all'||String(m.course_id)===course)
    && (mType==='all'||(m.type||'doc')===mType)
    && (m.title+' '+m.course_name).toLowerCase().includes(keyword));
  const types=[...new Set(materials.map(m=>m.type||'doc'))];
  const size=12;
  const current=Math.min(page,Math.max(1,Math.ceil(filtered.length/size)));
  return <section className="space-y-4 rounded-xl border bg-card p-4">
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 md:flex md:flex-wrap">
      <SearchField className="col-span-3 w-full max-md:[&_input]:h-11 md:w-60" value={mQ} onChange={e=>{setMQ(e.target.value);setPage(1);}} placeholder={uiText("搜索材料标题或课程")}/>
      <ChoiceField className="min-w-0 max-md:min-h-11 max-md:w-full max-md:px-2 [&_[data-slot=select-value]]:truncate" label={uiText("材料课程")} value={course} onChange={v=>{setCourse(v);setPage(1);}}
        options={[{value:'all',label:'全部课程'},...Array.from(courses,([value,label])=>({value,label}))]}/>
      <ChoiceField className="min-w-0 max-md:min-h-11 max-md:w-full max-md:px-2 [&_[data-slot=select-value]]:truncate" label={uiText("材料类型")} value={mType} onChange={v=>{setMType(v);setPage(1);}}
        options={[{value:'all',label:'全部类型'},...types.map(value=>({value,label:TYPE_LABEL[value]||value}))]}/>
      <Button className="max-md:h-11 max-md:px-2" variant="ghost" onClick={()=>{setMQ('');setMType('all');setCourse('all');setPage(1);}}><UiLabel>重置</UiLabel></Button>
    </div>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {filtered.slice((current-1)*size,current*size).map(m=>(
        <button type="button" key={m.id} onClick={() => openMaterial(m)}
          className="flex min-w-0 items-center gap-3 rounded-lg border px-3 py-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/40">
          <FeatureIcon name={materialIcon(m.type)} className="size-7 shrink-0"/>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium" title={m.title}>{m.title}</span>
            <span className="mt-1 block truncate text-xs text-muted-foreground"><UiLabel>{TYPE_LABEL[m.type] || '材料'}</UiLabel> · {m.course_name}</span>
          </span>
          {m.behavior?.is_completed || m.behavior?.progress != null ? (
            <Badge className="shrink-0 bg-accent text-primary"><UiLabel>{m.behavior.is_completed ? '已看完' : `${m.behavior.progress}%`}</UiLabel></Badge>
          ) : (
            <span className="shrink-0 text-xs text-muted-foreground"><UiLabel>未学</UiLabel></span>
          )}
        </button>
      ))}
    </div>
    {!filtered.length && <p className="py-6 text-center text-sm text-muted-foreground"><UiLabel>{materials.length?'没有符合筛选的学习材料':'暂无学习材料'}</UiLabel></p>}
    <Pager page={current} total={filtered.length} size={size} onChange={setPage}/>
  </section>;
}
