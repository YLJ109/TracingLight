import { Label as UiLabel } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useState,useEffect,useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Timer,PlayCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent,DialogTitle } from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api-fetch';
import { readingMinutesFromSeconds,readingScoreFromMinutes } from '@/lib/reading-score';
import { resolveVideoEmbed } from '@/lib/video-embed';
import { materialIcon, TYPE_LABEL,type MaterialReadable } from './material-library';

export function MaterialReader({reading,minutes,onClose}:{reading:MaterialReadable;minutes:number;onClose:(navigating?:boolean)=>void}){
  const router=useRouter();
  const [saving,setSaving]=useState(false);
  const [failed,setFailed]=useState(false);
  const [started]=useState(()=>Date.now());
  const contentRef = useRef<HTMLDivElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);

  const [videoDone, setVideoDone] = useState(false);
  const [readSeconds, setReadSeconds] = useState(0);
  const readingEmb = reading && reading.type === 'video' && reading.url ? resolveVideoEmbed(reading.url) : null;

  useEffect(()=>{
    const timer=setInterval(()=>setReadSeconds(Math.floor((Date.now()-started)/1000)),1000);
    return ()=>clearInterval(timer);
  },[started]);
  const readMinutes=readingMinutesFromSeconds(readSeconds);
  const projectedY=readingScoreFromMinutes(minutes+readMinutes)-readingScoreFromMinutes(minutes);
  const handleContentScroll = () => {
    const el = contentRef.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    const pct = max <= 0 ? 100 : Math.round((Math.max(0, el.scrollTop) / max) * 100);
    setScrollProgress(Math.max(0, Math.min(100, pct)));
    if (max <= 0 || el.scrollTop >= max - 10) setReachedEnd(true);
  };


  async function closeMaterial(destination?:string){
    if(saving)return;
    const elapsed=Math.floor((Date.now()-started)/1000);
      let isDone = false;
      let reportedProgress = 0;
      if (readingEmb) {
        const durSec = (reading.duration_minutes || 0) * 60;
        isDone = videoDone || (durSec > 0 && elapsed >= durSec);
        reportedProgress = isDone ? 100 : durSec > 0 ? Math.min(95, Math.round((elapsed / durSec) * 100)) : Math.min(95, Math.round((elapsed / 120) * 100));
      } else {
        const noScroll = (contentRef.current && contentRef.current.scrollHeight <= contentRef.current.clientHeight + 2);
        isDone = (noScroll || reachedEnd) && !!reading.content && elapsed >= (noScroll ? 5 : 1);
        reportedProgress = isDone ? 100 : Math.max(0, Math.min(95, scrollProgress));
      }

    setSaving(true);
    try {
      const response=await apiFetch('/api/student/behavior',{
        method:'POST',signal:AbortSignal.timeout(8000),
        body:JSON.stringify({material_id:reading.id,watch_duration:elapsed,progress:reportedProgress,is_completed:isDone}),
      });
      if(!response.ok||!(await response.json()).success)throw new Error();
      onClose(Boolean(destination));
      if(destination)router.push(destination);
    }catch{
      setFailed(true);
      setSaving(false);
    }
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!saving){if(failed)onClose();else void closeMaterial();}}}>
    <DialogContent showCloseButton={!saving} aria-describedby={undefined} className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden rounded-xl bg-card p-0 sm:max-w-2xl">
          <div className="flex min-w-0 shrink-0 items-center gap-3 border-b bg-muted/30 py-4 pl-4 pr-12">
              <FeatureIcon name={materialIcon(reading.type)} className="size-8 shrink-0"/>
              <div className="min-w-0">
                <DialogTitle className="truncate" title={reading.title}>{reading.title}</DialogTitle>
                <p className="text-xs text-muted-foreground mt-0.5">{reading.course_name} · <UiLabel>{TYPE_LABEL[reading.type] || '文档'}</UiLabel><UiLabel>{reading.is_required ? ' · 必学' : ''}</UiLabel></p>
              </div>
          </div>
            <div className="min-h-0 flex-1 overflow-auto [overflow-wrap:anywhere] px-5 py-4" ref={contentRef} onScroll={handleContentScroll}>
              {readingEmb && (
                <div className="mb-4">
                  {readingEmb.kind === 'native' ? (
                    <video src={readingEmb.src} controls playsInline className="w-full aspect-video rounded-xl bg-black" />
                  ) : (
                    <iframe
                      src={readingEmb.src}
                      title={reading.title}
                      allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                      allowFullScreen
                      scrolling="no"
                      frameBorder={0}
                      className="w-full aspect-video rounded-xl bg-black"
                    />
                  )}
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs text-primary">
                      <Timer className="w-3.5 h-3.5" /> <UiLabel>已观看</UiLabel> {readSeconds} <UiLabel>秒</UiLabel>
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-muted text-primary font-medium shrink-0">
                      <UiLabel>{readingEmb.kind === 'bilibili' ? '哔哩哔哩在线播放' : readingEmb.kind === 'youtube' ? 'YouTube 在线播放' : '站内视频直链'}</UiLabel>
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <a href={readingEmb.externalUrl} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline"><UiLabel>新窗口打开原视频</UiLabel></a>
                    <a
                      href={`https://search.bilibili.com/all?keyword=${encodeURIComponent(reading.title)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-w-0 items-center gap-1 text-xs text-primary hover:underline"
                    >
                      <PlayCircle className="w-3.5 h-3.5" /> <UiLabel>B站搜《</UiLabel>{reading.title}<UiLabel>》看相关视频</UiLabel>
                    </a>
                  </div>
                </div>
              )}
              {reading.type === 'video' && !readingEmb && (
                <div className="mb-4">
                  <div className="w-full aspect-video rounded-xl bg-muted/50 flex flex-col items-center justify-center gap-3 text-center px-6">
                    <PlayCircle className="w-10 h-10 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground"><UiLabel>该视频暂未配置可内嵌的播放地址</UiLabel></p>
                    <a
                      href={`https://search.bilibili.com/all?keyword=${encodeURIComponent(reading.title)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg border bg-card px-4 py-2 text-sm font-medium text-primary transition-colors hover:bg-accent"
                    >
                      <PlayCircle className="w-4 h-4" /> <UiLabel>在哔哩哔哩搜索相关「</UiLabel>{reading.title}<UiLabel>」并播放</UiLabel>
                    </a>
                  </div>
                </div>
              )}
              <p className="text-sm leading-relaxed text-foreground whitespace-pre-wrap">{reading.content || <UiLabel>暂无内容</UiLabel>}</p>
            </div>
            <div className="shrink-0 border-t px-4 py-3">
              {/* P0-3 实时阅读时长与得分反馈 */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3 rounded-lg bg-muted/40 border px-3 py-2 text-sm">
                <span className="inline-flex items-center gap-1.5 text-foreground">
                  <Timer className="w-4 h-4" /> <UiLabel>本次已读</UiLabel> <b>{readMinutes}</b> <UiLabel>分钟</UiLabel>
                </span>
                <span className="text-foreground"><UiLabel>预计阅读投入</UiLabel> <b>+{projectedY}</b> <UiLabel>分</UiLabel><span className="text-xs text-muted-foreground"><UiLabel>（封顶 25）</UiLabel></span></span>
              </div>
              {readingEmb && (
                <button
                  onClick={() => setVideoDone(true)}
                  className={`w-full mb-3 py-2 rounded-lg text-sm font-medium transition-colors ${videoDone ? 'bg-success/10 text-success' : 'bg-primary text-primary-foreground hover:opacity-90'}`}
                >
                  <UiLabel>{videoDone ? '已标记看完 ✓' : '看完啦，标记完成'}</UiLabel>
                </button>
              )}
              {failed?<div role="alert" className="space-y-2 text-sm">
                <p><UiLabel>未能确认记录。请先核对阅读时长，避免重复累计。</UiLabel></p>
                <Button variant="outline" onClick={()=>onClose()}><UiLabel>关闭并刷新</UiLabel></Button>
              </div>:<>
                <div className="grid grid-cols-3 gap-2">
                  <Button size="sm" variant="outline" disabled={saving} onClick={()=>closeMaterial('/student/errors')}> <UiLabel>复习错题</UiLabel></Button>
                  <Button size="sm" variant="outline" disabled={saving} onClick={()=>closeMaterial('/student/knowledge-graph?course_id='+reading.course_id)}> <UiLabel>看知识图谱</UiLabel></Button>
                  <Button size="sm" variant="outline" disabled={saving} onClick={()=>closeMaterial('/student/assistant?q=' + encodeURIComponent(`我正在学《${reading.title}》（${reading.course_name}），请帮我提炼核心知识点、梳理重点，并用例子帮我理解`))}> <UiLabel>问 AI 老师</UiLabel></Button>
                </div>
                <p role="status" className="mt-2 text-xs text-muted-foreground"><UiLabel>{saving?'正在保存阅读进度…':'关闭或前往其他页面时保存阅读进度'}</UiLabel></p>
              </>}
            </div>
    </DialogContent>
  </Dialog>;
}
