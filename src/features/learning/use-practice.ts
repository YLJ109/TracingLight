import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api-fetch';
import type { ErrorItem } from './error-card';

type Source = Pick<ErrorItem,'id'|'knowledge_point_id'|'knowledge_point_name'>;
interface Practice {
  source:Source;
  submitting:boolean;
    loading: boolean;
    practiceId: string;
    step: number;
    questions: Array<{ index: number; content: string; question_type: string; difficulty: string; options: Record<string, string> | null; default_score: number }>;
    answers: Record<number, string>;
    result: {
      results: Array<{ index: number; total_score: number; full_score: number; is_correct: boolean; comment: string; correct_answer: string; analysis: string }>;
      correct_count: number;
      total: number;
      score_percent: number;
    } | null;
    error: string;
}

export function usePractice(onTopicDone?:(id:number)=>void) {
  const [practice,setPractice]=useState<Practice|null>(null);
  const [cache,setCache]=useState(new Map<number,Practice>());
  const request=useRef<AbortController|null>(null);
  const submitting=useRef(false);
  useEffect(()=>()=>request.current?.abort(),[]);

  function close() {
    if(submitting.current)return;
    request.current?.abort();
    if(practice?.result && onTopicDone){
      setCache(prev=>{const next=new Map(prev);next.delete(practice.source.id);return next;});
    }else if(practice?.practiceId) setCache(prev=>new Map(prev).set(practice.source.id,{...practice,error:''}));
    setPractice(null);
  }

  async function startPractice({id,knowledge_point_id,knowledge_point_name}:Source) {
    if(submitting.current)return;
    request.current?.abort();
    const saved=cache.get(id);
    if(saved){setPractice(saved);return;}
    const controller=new AbortController();
    request.current=controller;
    const initial:Practice={source:{id,knowledge_point_id,knowledge_point_name},loading:true,submitting:false,
      practiceId:'',step:0,questions:[],answers:{},result:null,error:''};
    setPractice(initial);
    try {
      const res=await apiFetch('/api/student/practice/generate',{
        method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify(onTopicDone?{knowledge_point_id}:{error_book_id:id}),
      });
      const d=await res.json();
      if(controller.signal.aborted)return;
      if(!res.ok || !d.success || !d.data?.practice_id || !Array.isArray(d.data.questions) || !d.data.questions.length){
        setPractice({...initial,loading:false,error:d.error || '未生成有效练习，请重试'});
        return;
      }
      setPractice({...initial,loading:false,practiceId:d.data.practice_id,questions:d.data.questions});
    } catch {
      if(!controller.signal.aborted)setPractice({...initial,loading:false,error:'生成失败，请检查网络后重试'});
    }
  }

  async function submitPractice() {
    if(!practice?.practiceId || practice.result || submitting.current)return;
    submitting.current=true;
    setPractice({...practice,submitting:true,error:''});
    try {
      const res = await apiFetch('/api/student/practice/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          practice_id: practice.practiceId,
          knowledge_point_id: practice.source.knowledge_point_id,
          answers: practice.questions.map((q) => ({ index: q.index, student_answer: practice.answers[q.index] || '' })),
        }),
      });
      const d=await res.json();
      if(res.status===404){
        setCache(prev=>{const next=new Map(prev);next.delete(practice.source.id);return next;});
        setPractice({...practice,practiceId:'',questions:[],error:'练习已过期，请重新生成'});
      } else if(!res.ok || !d.success || !Array.isArray(d.data?.results)){
        setPractice({...practice,error:d.error || '提交失败，请重试'});
      } else {
        setPractice({...practice,error:'',result:d.data});
        onTopicDone?.(practice.source.knowledge_point_id);
      }
    } catch {
      setPractice({...practice,error:'提交失败，请检查网络后重试'});
    } finally {
      submitting.current=false;
    }
  }
  return {practice,setPractice,startPractice,submitPractice,close,cache};
}
