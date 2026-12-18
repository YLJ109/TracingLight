import { useUiText } from '@/i18n/locale';
import { Minus, Plus, Scan } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function MapControls({zoomIn,zoomOut,reset,zoomPercent}:{
  zoomIn:()=>void;zoomOut:()=>void;reset:()=>void;zoomPercent:number;
}) {
  const uiText=useUiText();
  return <div className="flex shrink-0 items-center gap-0.5 rounded-lg border bg-card text-card-foreground">
    <Button variant="ghost" size="icon" className="max-md:size-11" aria-label={uiText("缩小图谱")} onClick={zoomOut}><Minus/></Button>
    <span className="min-w-11 text-center text-xs font-medium tabular-nums">{zoomPercent}%</span>
    <Button variant="ghost" size="icon" className="max-md:size-11" aria-label={uiText("放大图谱")} onClick={zoomIn}><Plus/></Button>
    <span className="h-4 border-l"/>
    <Button variant="ghost" size="icon" className="max-md:size-11" title={uiText("适应画布")} aria-label={uiText("适应画布")} onClick={reset}><Scan/></Button>
  </div>;
}
