'use client';

import { localMessage } from '@/i18n/locale';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api-fetch';
import { toast } from 'sonner';

export function useWorkspaceData<T>(url:string, interval=0) {
  const [data,setData] = useState<T>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [now,setNow] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const submitting = useRef(false);
  const offset = useRef(0);
  const loadLatest = useCallback(async ():Promise<T | undefined>=>{
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const timer = setTimeout(()=>controller.abort(),10000);
    try {
      const res = await apiFetch(url,{method:'GET',signal:controller.signal,cache:'no-store'});
      const value = await res.json();
      if (pending.current!==controller) return;
      if (!res.ok) {
        if (res.status===401 || res.status===403) setData(undefined);
        throw new Error(value.error || '加载失败');
      }
      if (value.now) {
        offset.current = value.now-Date.now();
        setNow(value.now);
      }
      setData(value);
      setError('');
      return value;
    } catch (err) {
      if (pending.current===controller) {
        setError(controller.signal.aborted?'请求超时':err instanceof TypeError || err instanceof SyntaxError?'连接失败，请检查网络':'加载失败');
        if (err instanceof Error && err.name==='Error') setError(err.message);
      }
    } finally {
      clearTimeout(timer);
      if (pending.current===controller) pending.current=null;
    }
  },[url]);
  const refresh = useCallback(async ()=>{ await loadLatest(); },[loadLatest]);
  useEffect(()=>{
    setData(undefined);
    void refresh();
    const poll = interval ? setInterval(()=>{ if (!document.hidden && !pending.current && !submitting.current) void refresh(); },interval) : undefined;
    const clock = interval ? setInterval(()=>setNow(Date.now()+offset.current),1000) : undefined;
    window.addEventListener('focus',refresh);
    return ()=>{ pending.current?.abort(); pending.current=null; clearInterval(poll); clearInterval(clock); window.removeEventListener('focus',refresh); };
  },[interval,refresh]);
  async function submit(body:object, message:string, onSuccess?:()=>void, confirmId?:(latest:T)=>number|undefined) {
    if (submitting.current) return;
    submitting.current=true;
    setBusy(true);
    let rechecked=false;
    try {
      let id:number|undefined;
      try {
        const res = await apiFetch(url,{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
        const value = await res.json();
        if (!res.ok) {
          toast.error(localMessage(value?.error || '操作失败'));
          return;
        }
        id=value.id;
      } catch (err) {
        if (!confirmId) throw err;
        // A missing receipt is ambiguous. Read once without replaying the write.
        rechecked=true;
        const latest=await loadLatest();
        if (!latest) throw new Error('提交结果未确认，请刷新后核对');
        id=confirmId(latest);
        if (!id) throw new Error('暂未查到提交记录，请核对后重试');
      }
      toast.success(localMessage(message));
      onSuccess?.();
      return id;
    } catch (err) { toast.error(localMessage(err instanceof Error && err.name==='Error' ? err.message : '提交结果未确认，请刷新后核对')); }
    finally { if (!rechecked) await refresh(); submitting.current=false; setBusy(false); }
  }
  return {data,now,error,busy,refresh,submit};
}
