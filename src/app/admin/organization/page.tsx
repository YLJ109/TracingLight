'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { ConfirmAction } from '@/features/admin/confirm-action';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AsyncState } from '@/components/ui/async-state';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { PageFrame, ChoiceField } from '@/components/ui/workspace';
import { Pencil, Trash2, Plus } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';

const kinds=['schools','colleges','majors','classes'] as const;
const labels=['学校','学院','专业','班级'];
const icons=['org','book','course','people'] as const;
interface Item {id:number;name:string;school_id?:number;college_id?:number;major_id?:number}
type Tree=Record<typeof kinds[number],Item[]>;
const parentOf=(item:Item)=>item.school_id??item.college_id??item.major_id;

export default function Organization() {
  const uiText=useUiText();
  const {data,error,busy,refresh,submit}=useWorkspaceData<{data:{organization:Tree}}>('/api/admin/overview?view=organization');
  const [path,setPath]=useState<number[]>([]);
  const [remove,setRemove]=useState<{level:number;item:Item}>();
  const [editor,setEditor]=useState<{level:number;item?:Item;parent?:number}>();
  if (error) return <AsyncState state="error" error={uiText(error)} onRetry={refresh}/>;
  if (!data) return <AsyncState state="loading"/>;
  const tree=data.data.organization;
  const selected:number[]=[];
  const columns=kinds.map((kind,i)=>{
    const rows=tree[kind].filter(row=>!i || parentOf(row)===selected[i-1]);
    selected.push(rows.find(r=>r.id===path[i])?.id??rows[0]?.id??0);
    return rows;
  });
  function follow(level:number,id:number,parent?:number) {
    const next=[id];
    for (let i=level-1;i>=0 && parent;i--) {
      next.unshift(parent);
      const ancestor=tree[kinds[i]].find(row=>row.id===parent);
      parent=ancestor && parentOf(ancestor);
    }
    setPath(next);
  }
  return <PageFrame>
    <nav aria-label={uiText("已选组织")} className="flex flex-wrap items-center gap-2 break-all text-sm text-muted-foreground">
      {columns.map((rows,i)=>selected[i]?<span key={i}>{i>0 && <span className="mr-2">/</span>}
        {rows.find(row=>row.id===selected[i])?.name}</span>:null)}
    </nav>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {columns.map((rows,i)=><section key={kinds[i]} className="min-w-0 rounded-xl border bg-card">
        <header className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b bg-primary/[0.035] p-3">
          <h2 className="flex items-center gap-2 font-semibold">
            <FeatureIcon name={icons[i]} className="size-6"/><UiLabel>{labels[i]}</UiLabel>
            <span className="text-sm font-normal tabular-nums text-muted-foreground">{rows.length}</span>
          </h2>
          <Button size="sm" aria-label={uiText('新增'+labels[i])} variant="outline" disabled={busy||!!i&&!selected[i-1]}
            onClick={()=>setEditor({level:i,parent:selected[i-1]})}><Plus/><UiLabel>新增</UiLabel></Button>
        </header>
        <div className="max-h-[48vh] space-y-1 overflow-auto p-2 xl:max-h-[65vh]">
          {!rows.length && <p className="p-4 text-sm text-muted-foreground"><UiLabel>暂无</UiLabel><UiLabel>{labels[i]}</UiLabel></p>}
          {rows.map(row=><div key={row.id} className={'flex items-center rounded-lg px-2 '+(row.id===selected[i]?'bg-accent font-medium text-accent-foreground':'hover:bg-muted')}>
            <button className="min-w-0 flex-1 break-all py-3 text-left text-sm" aria-pressed={row.id===selected[i]}
              onClick={()=>setPath([...selected.slice(0,i),row.id])}>{row.name}</button>
            {row.id===selected[i] && <>
              <Button variant="ghost" size="icon" aria-label={uiText('编辑'+row.name)} onClick={()=>setEditor({level:i,item:row,parent:parentOf(row)})}><Pencil/></Button>
              <Button variant="ghost" size="icon" aria-label={uiText('删除'+row.name)} disabled={busy} onClick={()=>setRemove({level:i,item:row})}><Trash2/></Button>
            </>}
          </div>)}
        </div>
      </section>)}
    </div>
    {remove && <ConfirmAction title={uiText('删除'+labels[remove.level])} action="确认删除" destructive busy={busy}
      onClose={()=>setRemove(undefined)} onConfirm={()=>void submit({
        action:'delete',kind:kinds[remove.level],id:remove.item.id,name:remove.item.name,
      },'已删除',()=>setRemove(undefined))}>
      <UiLabel>确认删除「</UiLabel>{remove.item.name}<UiLabel>」？有关联数据的组织无法删除。</UiLabel>
    </ConfirmAction>}
    <Dialog open={!!editor} onOpenChange={open=>{if(!open&&!busy)setEditor(undefined);}}>
      {editor && <DialogContent>
        <DialogTitle><UiLabel>{editor.item?'编辑':'新增'}</UiLabel><UiLabel>{labels[editor.level]}</UiLabel></DialogTitle>
        <form className="space-y-3" onSubmit={e=>{
          e.preventDefault();
          void submit({action:'save',kind:kinds[editor.level],id:editor.item?.id,
            parent:editor.parent,name:new FormData(e.currentTarget).get('name')},'组织已保存',()=>setEditor(undefined))
              .then(id=>{if (id) follow(editor.level,id,editor.parent);});
        }}>
          {editor.level>0 && <ChoiceField label={uiText("上级组织")} className="w-full" value={String(editor.parent)}
            options={tree[kinds[editor.level-1]].map(row=>({value:String(row.id),label:row.name+' · '+row.id}))}
            onChange={value=>setEditor({...editor,parent:Number(value)})}/>}
          <label className="block space-y-2 text-sm"><UiLabel>名称</UiLabel><Input required maxLength={80} name="name" aria-label={uiText("名称")} placeholder={uiText("名称")} defaultValue={editor.item?.name}/></label>
          <Button type="submit" disabled={busy}><UiLabel>保存</UiLabel></Button>
        </form>
      </DialogContent>}
    </Dialog>
  </PageFrame>;
}
