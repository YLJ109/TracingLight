import { localMessage } from '@/i18n/locale';
import { useEffect,useRef,useState } from 'react';
import { apiFetch } from '@/lib/api-fetch';
import { toast } from 'sonner';
import type { Candidate } from './questions';

export interface GenerationConfig {
  course:string;
  topic:string;
  type:string;
  difficulty:string;
  count:string;
  prompt:string;
}

export function useGeneration() {
  const [config,setConfig]=useState<GenerationConfig>({
    course:'',topic:'',type:'single_choice',difficulty:'medium',count:'3',prompt:'',
  });
  const [items,setItems]=useState<Candidate[]>([]);
  const [selected,setSelected]=useState(new Set<number>());
  const [saved,setSaved]=useState(0);
  const [issue,setIssue]=useState('');
  const [generating,setGenerating]=useState(false);
  const [saving,setSaving]=useState(false);
  const current=useRef<AbortController|null>(null);
  useEffect(()=>()=>current.current?.abort(),[]);

  function changeScope(course:string,topic:string) {
    if(config.course===course&&config.topic===topic)return;
    if(items.length&&!window.confirm(localMessage('切换会清除未入库的候选题，继续吗？')))return;
    setConfig(prev=>({...prev,course,topic}));
    setSaved(0);
    setIssue('');
    setItems([]);
    setSelected(new Set());
  }

  async function generate() {
    const {course,topic,type,difficulty,count,prompt}=config;
    if(!topic||!course||current.current||saving)return;
    if(!Number.isInteger(+count)||+count<1||+count>20)return setIssue('请输入 1 到 20 的整数题量');
    if(items.length&&!window.confirm(localMessage('生成成功后会替换当前候选题，继续吗？')))return;
    const controller=new AbortController();
    current.current=controller;
    setGenerating(true);
    setIssue('');
    try {
      const res=await apiFetch('/api/ai/generate-questions',{
        method:'POST',signal:controller.signal,
        body:JSON.stringify({course_id:+course,knowledge_point_id:+topic,question_type:type,
          difficulty,count:+count,persist:false,custom_prompt:prompt}),
      });
      const result=await res.json();
      if(controller.signal.aborted)return;
      if(!res.ok||!result.success)return setIssue(result.error||'生成失败，请重试');
      const rows:Candidate[]=result.data?.generated;
      if(!Array.isArray(rows)||!rows.length||rows.some(q=>q.course_id!==+course||q.knowledge_point_id!==+topic)){
        return setIssue('未收到当前知识点的有效题目，请重试');
      }
      setItems(rows);
      setSelected(new Set(rows.map((_,i)=>i)));
      setSaved(0);
    } catch {
      if(!controller.signal.aborted)setIssue('生成失败，请检查网络后重试');
    } finally {
      if(current.current===controller){current.current=null;setGenerating(false);}
    }
  }

  function discard(indices:Set<number>) {
    const remaining=items.map((_,i)=>i).filter(i=>!indices.has(i));
    setItems(remaining.map(i=>items[i]));
    setSelected(new Set(remaining.flatMap((i,next)=>selected.has(i)?[next]:[])));
  }

  async function save() {
    if(!selected.size||saving||generating)return;
    setSaving(true);
    setIssue('');
    const stored=new Set<number>();
    const failed:string[]=[];
    try {
      for(const i of selected) {
        const q=items[i];
        try {
          const response=await apiFetch('/api/teacher/questions/bank',{
            method:'POST',body:JSON.stringify({...q,source:'ai'}),
          });
          const result=await response.json();
          if(response.ok&&result.success)stored.add(i);
          else failed.push(result.error||'保存失败');
        } catch {
          failed.push('未确认写入结果，重试前请先核对题库');
        }
      }
      discard(stored);
      setSaved(total=>total+stored.size);
      if(failed.length)setIssue(failed.length+' 题入库失败。'+[...new Set(failed)].join('。'));
    } finally {
      setSaving(false);
    }
  }

  function toggle(index:number) {
    setSelected(prev=>{
      const next=new Set(prev);
      if(next.has(index))next.delete(index);else next.add(index);
      return next;
    });
  }
  function cancel(){
    current.current?.abort();
    toast.info(localMessage('已停止等待本次生成'));
  }
  return {config,setConfig,changeScope,items,selected,toggle,saved,issue,generating,saving,generate,cancel,save,
    remove:(index:number)=>discard(new Set([index]))};
}

export type Generation=ReturnType<typeof useGeneration>;
