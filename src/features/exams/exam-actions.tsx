'use client';

import { Label as UiLabel, localMessage } from '@/i18n/locale';
import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogFooter } from '@/components/ui/dialog';

export interface Exam {
  id:number;title:string;course_id:number;course_name:string;description?:string;
  time_mode:string;duration:number;start_at:string;end_at:string|null;total_score:number;
  status:string;state:string;attempt_deadline?:string;has_subjective:boolean;
  submitted_count:number;enrolled_count:number;class_ids?:number[];grades_published:boolean;
}
const labels={publish:'发布考试',close:'提前结束',remove:'删除草稿'};
export function ExamActions({exam,refresh}:{exam:Exam;refresh:()=>Promise<void>}) {
  const [pending,setPending]=useState<keyof typeof labels>();
  const [busy,setBusy]=useState(false);
  const path='/teacher/exams/'+exam.id;
  async function confirm() {
    if(!pending||busy)return;
    setBusy(true);
    try {
      const remove=pending==='remove';
      const response=await apiFetch('/api'+path+(remove?'':'/status'),remove?{method:'DELETE'}:{method:'POST',body:JSON.stringify({action:pending})});
      const result=await response.json();
      if (!response.ok) {toast.error(localMessage(result.error||'操作失败'));return;}
      setPending(undefined);
      toast.success(localMessage(labels[pending]+'成功'));
    } catch {toast.error(localMessage('操作结果未确认，请刷新核对'));}
    finally {await refresh();setBusy(false);}
  }
  return <div className="flex flex-wrap items-center justify-end gap-2 max-md:grid max-md:grid-cols-2 max-md:[&>*]:px-2">
    {exam.status==='draft'?<>
      <Button variant="ghost" onClick={()=>setPending('remove')}><UiLabel>删除</UiLabel></Button>
      <Button onClick={()=>setPending('publish')}><UiLabel>发布考试</UiLabel></Button>
    </>:<>
      {exam.status!=='closed' && <>
        <Button variant="ghost" onClick={()=>setPending('close')}><UiLabel>提前结束</UiLabel></Button>
        <Button asChild><Link href={path+'/monitor'}><UiLabel>实时监考</UiLabel></Link></Button>
      </>}
      <Button variant="outline" asChild><Link href={path+'/grading'}><UiLabel>考试复核</UiLabel></Link></Button>
      <Button variant="outline" asChild><Link href={path+'/report'}><UiLabel>成绩报表</UiLabel></Link></Button>
    </>}
    <Dialog open={!!pending} onOpenChange={open=>{if(!open&&!busy)setPending(undefined);}}>
      {pending&&<DialogContent>
        <DialogTitle><UiLabel>{labels[pending]}</UiLabel></DialogTitle>
        <DialogDescription className="break-all">《{exam.title}》
          <UiLabel>{pending==='close'?'将停止入场，进行中的答卷按已保存的内容提交。':pending==='remove'?'删除后无法恢复。':'将向报考学生发送站内通知。'}</UiLabel>
        </DialogDescription>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={()=>setPending(undefined)}><UiLabel>取消</UiLabel></Button>
          <Button disabled={busy} variant={pending==='publish'?'default':'destructive'} onClick={confirm}><UiLabel>{busy?'处理中…':'确认'+labels[pending]}</UiLabel></Button>
        </DialogFooter>
      </DialogContent>}
    </Dialog>
  </div>;
}
