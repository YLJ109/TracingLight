import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { apiFetch } from '@/lib/api-fetch';
import { clearDraft, draftKey, storeDraft, type DraftAnswer, type DraftLocation } from './local-draft';
import type { TakeData } from './take-types';

interface Time {deadline:string;now:number}
const savedMessage=(revision:number)=>'已保存 '+new Date(revision).toLocaleTimeString('zh-CN');

export function useAnswerSave(data:TakeData|null,snapshot:()=>DraftAnswer[],submitted:RefObject<boolean>,clockRef:RefObject<Time>) {
  const revision=useRef(0);
  const pending=useRef<Promise<void>|null>(null);
  const dirty=useRef(false);
  const editVersion=useRef(0);
  const first=useRef(true);
  const local=useRef<Promise<DraftLocation>|null>(null);
  const [message,setMessage]=useState('');
  const [failed,setFailed]=useState(false);

  const initialize=useCallback((paper:TakeData,restored:boolean)=>{
    revision.current=paper.revision;
    first.current=!restored;
    dirty.current=false;
    setFailed(false);
  },[]);

  const cache=useCallback((paper:TakeData)=>{
    const clock=clockRef.current;
    local.current=storeDraft(paper,revision.current,snapshot(),Date.parse(clock.deadline)-clock.now);
  },[clockRef,snapshot]);

  const markEdited=useCallback(()=>{
    if(!data || submitted.current)return;
    if(first.current){
      first.current=false;
      // A read-only reload must not advance another tab's revision.
      if(revision.current>0){setMessage(savedMessage(revision.current));return;}
    }
    editVersion.current++;
    dirty.current=true;
    cache(data);
    setMessage('修改待保存');
  },[data,cache,submitted]);

  const send=useCallback(async()=>{
    if(!data)return;
    try {
      while(dirty.current && !submitted.current){
        dirty.current=false;
        const version=editVersion.current;
        const answers=snapshot();
        if(!answers.length)return;
        setMessage('正在保存…');
        const response=await apiFetch('/api/student/exams/'+data.exam.id+'/answer',{
          method:'POST',body:JSON.stringify({answers,revision:revision.current,attempt_id:data.attempt.id}),
          signal:AbortSignal.timeout(8000),
        });
        const result=await response.json();
        if(!response.ok){
          dirty.current=true;
          setFailed(true);
          setMessage(result.error||'保存未确认');
          return;
        }
        clockRef.current={deadline:result.deadline,now:result.now-Date.now()};
        const confirmed=Date.parse(result.saved_at);
        if(!Number.isSafeInteger(confirmed) || confirmed<=revision.current) throw Error('Invalid draft acknowledgement');
        revision.current=confirmed;
        setFailed(false);
        clearDraft(draftKey(data.student.id,data.exam.id),data.attempt.id,confirmed);
        // A late acknowledgement only advances the base revision of a newer local edit.
        if(version===editVersion.current){
          setMessage(savedMessage(revision.current));
        } else {
          cache(data);
          setMessage('修改待保存');
        }
      }
    } catch {
      dirty.current=true;
      setFailed(true);
      const location=await local.current;
      setMessage(location==='device'?'本机已加密暂存，联网后重试':location==='tab'?'仅存本标签页，联网后重试':'保存未确认，请保持页面打开');
    } finally {pending.current=null;}
  },[data,snapshot,submitted,clockRef,cache]);
  const save=useCallback(()=>{
    if(!data || submitted.current || !dirty.current)return;
    if(!pending.current)pending.current=send();
    return pending.current;
  },[data,send,submitted]);
  useEffect(()=>{
    const retry=()=>void save();
    window.addEventListener('online',retry);
    return ()=>window.removeEventListener('online',retry);
  },[save]);
  return {save,message,failed,revision,pending,markEdited,initialize};
}
