import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { apiPost } from '@/lib/api-fetch';

export interface Task {
  id:number; studentName:string|null; assignmentTitle:string|null; courseName:string|null;
  questionContent:string; questionType:string; totalScore:number|null; fullScore:number;
  status:string; retryCount:number; errorMessage:string|null; createdAt:string|null;
}

export function TaskDetails({task,status,close,refresh}:{task:Task;status:string;close:()=>void;refresh:()=>Promise<void>}) {
  const uiText=useUiText();
  const [action,setAction]=useState<'retry'|'force_complete'>();
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const repairable=['pending','processing','failed'].includes(task.status);
  async function repair(score:FormDataEntryValue|null) {
    if (saving || !action) return;
    setSaving(true);
    setError('');
    try {
      const response=await apiPost('/api/admin/grading-queue/repair',{
        task_id:task.id,action,force_score:score?Number(score):undefined,
      });
      const result=await response.json();
      if (!response.ok || !result.success) {setError(result.error||'操作失败');return;}
      toast.success(localMessage(action==='retry'?'任务已重新排队':'批改任务已完成'));
      close();
    } catch {setError('结果未确认，请刷新后核对任务状态');}
    finally {setSaving(false);void refresh();}
  }
  return <Dialog open onOpenChange={open=>{if (!open && !saving) close();}}>
    <DialogContent>
      <DialogTitle><UiLabel>批改任务 #</UiLabel>{task.id} · {status}</DialogTitle>
      <div className="space-y-2 break-all text-sm">
        <p>{task.studentName} · {task.courseName} · {task.assignmentTitle}</p>
        <p>{task.questionContent}</p>
        <p className="text-muted-foreground"><UiLabel>创建于</UiLabel> {task.createdAt} <UiLabel>· 已重试</UiLabel> {task.retryCount??0} <UiLabel>次</UiLabel></p>
        {task.errorMessage && <p className="whitespace-pre-wrap text-destructive">{task.errorMessage}</p>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive"><UiLabel>{error}</UiLabel></p>}
      {action ? <form className="space-y-4" onSubmit={e=>{
        e.preventDefault();
        void repair(new FormData(e.currentTarget).get('score'));
      }}>
        {action==='force_complete'?<label className="block text-sm"><UiLabel>任务分数（0 至</UiLabel> {task.fullScore}）
          <Input name="score" type="number" min={0} max={task.fullScore} step="any" placeholder={uiText('留空沿用 '+(task.totalScore??0)+' 分')}/>
        </label>:<p className="text-sm"><UiLabel>重新排队会清除当前错误记录。</UiLabel></p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={()=>setAction(undefined)}><UiLabel>返回</UiLabel></Button>
          <Button type="submit" disabled={saving}><UiLabel>{saving?'处理中…':action==='retry'?'确认重试':'确认强制完成'}</UiLabel></Button>
        </DialogFooter>
      </form>:repairable && <DialogFooter>
        <Button variant="outline" onClick={()=>setAction('force_complete')}><UiLabel>强制完成</UiLabel></Button>
        <Button onClick={()=>setAction('retry')}><UiLabel>重试</UiLabel></Button>
      </DialogFooter>}
    </DialogContent>
  </Dialog>;
}
