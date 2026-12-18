import { useUiText } from '@/i18n/locale';
import { useEffect, useRef } from 'react';
import type { EChartsOption } from 'echarts';
import { initChart } from '@/lib/echarts-utils';

export function Chart({id,label,option,className}:{id?:string;label:string;option:EChartsOption;className:string}) {
  const uiText=useUiText();
  const box=useRef<HTMLDivElement>(null);
  const chart=useRef<ReturnType<typeof initChart> | null>(null);
  useEffect(()=>{
    const node=box.current!;
    const instance=initChart(node);
    chart.current=instance;
    const observer=new ResizeObserver(()=>{if (node.clientWidth) instance.resize();});
    observer.observe(node);
    return ()=>{observer.disconnect();instance.dispose();chart.current=null;};
  },[]);
  useEffect(()=>{chart.current?.setOption({animation:false,...option},true);},[option]);
  return <div id={id} ref={box} role="img" aria-label={uiText(label)} className={className}/>;
}
