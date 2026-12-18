'use client';

import { localMessage } from '@/i18n/locale';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

export interface Session {
  id:number; located:boolean; startedAt:number; endsAt:number; coded:boolean;
}
export function stamp(time:number) {
  return new Date(time).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
}
export function remaining(end:number, now:number) {
  const seconds = Math.max(0,Math.ceil((end-now)/1000));
  return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
}


export function locate() {
  return new Promise<{lat:number;lng:number;accuracy:number}>((resolve,reject)=>{
    const fail=()=>reject(new Error('定位失败或误差超过 100 米，请检查定位权限后重试'));
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if(coords.accuracy>100 || coords.accuracy<=0) return fail();
      resolve({lat:coords.latitude,lng:coords.longitude,accuracy:coords.accuracy});
    },fail,{enableHighAccuracy:true,timeout:10000,maximumAge:0});
  });
}

// 签到的定位权限弹窗可能持续数秒。离开当前课堂后，迟到的定位结果不能再触发提交。
export function useAttendanceLocation() {
  const [locating, setLocating] = useState(false);
  const pending = useRef(false);
  useEffect(() => () => { pending.current = false; }, []);

  async function requestLocation() {
    if (pending.current) return null;
    pending.current = true;
    setLocating(true);
    try {
      const position = await locate();
      return pending.current ? position : null;
    } catch (error) {
      if (pending.current) toast.error(localMessage(error instanceof Error ? error.message : '定位失败，请重试'));
      return null;
    } finally {
      if (pending.current) setLocating(false);
      pending.current = false;
    }
  }

  return { locating, requestLocation };
}
