'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Monitor, ScreenShare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-fetch';
import { examDeviceSupport, type CaptureDevices } from './device-support';

interface CaptureProps {
  examId: number;
  attemptId: number;
  onEvent: (type: string, severity: string, detail: Record<string, unknown>) => void;
}

type CaptureTrack = MediaStreamTrack & {
  getCaptureHandle?: () => {origin?: string; handle?: string} | null;
};

async function jpeg(video: HTMLVideoElement) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1440 / video.videoWidth, 1080 / video.videoHeight);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext('2d');
  if (!context || !canvas.width || !canvas.height) throw new Error('No frame');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.76, 0.55, 0.35]) {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob?.type === 'image/jpeg' && blob.size > 0 && blob.size <= 400 * 1024) return blob;
  }
  throw new Error('Frame too large');
}

export function ExamCapture({examId, attemptId, onEvent}: CaptureProps) {
  const uiText=useUiText();
  const session = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<'idle' | 'selecting' | 'active'>('idle');
  const [notice, setNotice] = useState('未共享');
  const report = useRef(onEvent);
  useEffect(() => { report.current = onEvent; }, [onEvent]);

  const stop = useCallback((message: string, event: string) => {
    session.current?.abort();
    session.current = null;
    setPhase('idle');
    setNotice(message);
    report.current(event, event === 'capture_stopped' ? 'info' : 'warn', {});
  }, []);

  useEffect(() => {
    const leave = () => {
      if (session.current) stop('共享已停止', 'capture_stopped');
    };
    window.addEventListener('pagehide', leave);
    window.addEventListener('popstate', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('popstate', leave);
      session.current?.abort();
      session.current = null;
    };
  }, [examId, attemptId, stop]);

  async function start() {
    if (session.current) return;
    const devices: CaptureDevices | undefined = navigator.mediaDevices;
    if (!devices?.setCaptureHandleConfig || !examDeviceSupport().share) {
      stop('当前浏览器无法验证考试标签页，可继续答题', 'capture_failed');
      return;
    }
    const controller = new AbortController();
    const {signal} = controller;
    session.current = controller;
    setPhase('selecting');
    setNotice('请选择当前考试标签页');
    const path = location.href;
    const handle = crypto.randomUUID();
    try {
      devices.setCaptureHandleConfig({handle, exposeOrigin:true, permittedOrigins:[location.origin]});
      signal.addEventListener('abort', () => devices.setCaptureHandleConfig?.({}), {once:true});
      const options = {
        audio:false, video:{displaySurface:'browser'}, preferCurrentTab:true,
        selfBrowserSurface:'include', surfaceSwitching:'exclude', monitorTypeSurfaces:'exclude',
      };
      const stream = await devices.getDisplayMedia(options);
      const release = () => stream.getTracks().forEach(track => track.stop());
      if (signal.aborted) { release(); return; }
      signal.addEventListener('abort',release,{once:true});
      const track: CaptureTrack | undefined = stream.getVideoTracks()[0];
      const matches = () => {
        const source = track?.getCaptureHandle?.();
        return location.href === path && track?.readyState === 'live' &&
          track.getSettings().displaySurface === 'browser' && stream.getTracks().length === 1 &&
          source?.origin === location.origin && source.handle === handle;
      };
      const mismatch = () => stop('仅可共享当前考试标签页，请重新选择', 'capture_mismatch');
      if (!matches()) return mismatch();
      track.addEventListener('ended', () => stop('共享已停止', 'capture_stopped'), {signal});
      track.addEventListener('capturehandlechange', () => { if (!matches()) mismatch(); }, {signal});
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      signal.addEventListener('abort', () => { video.pause(); video.srcObject = null; }, {once:true});
      await video.play();
      if (signal.aborted) return;
      if (!matches()) return mismatch();
      setPhase('active');
      setNotice('正在共享');
      report.current('capture_started','info',{});

      let sending = false;
      const timer = window.setInterval(async () => {
        if (sending || signal.aborted || document.hidden) return;
        sending = true;
        try {
          if (!matches()) return mismatch();
          const frame = await jpeg(video);
          if (signal.aborted || document.hidden) return;
          if (!matches()) return mismatch();
          const response = await apiFetch('/api/student/exams/' + examId + '/captures', {
            method:'POST', body:frame, signal:AbortSignal.any([signal, AbortSignal.timeout(10000)]),
            headers:{'Content-Type':'image/jpeg','x-attempt-id':String(attemptId)},
          });
          if (signal.aborted) return;
          if ([401,403,409,410].includes(response.status)) return stop('共享已停止', 'capture_stopped');
          if (!response.ok) throw new Error('Capture not accepted');
          setNotice('正在共享 · 已发送 ' + new Date().toLocaleTimeString('zh-CN'));
        } catch {
          if (signal.aborted) return;
          setNotice('共享中 · 本次发送失败，下分钟重试');
          report.current('capture_failed','warn',{});
        } finally {
          sending = false;
        }
      }, 60_000);
      signal.addEventListener('abort', () => window.clearInterval(timer), {once:true});
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof DOMException && ['NotAllowedError','AbortError'].includes(error.name)) {
        stop('未授权，可继续答题', 'capture_denied');
      } else stop('无法共享，可继续答题', 'capture_failed');
    }
  }

  const active = phase === 'active';
  const Icon = active ? ScreenShare : Monitor;
  return <section aria-label={uiText("监考截图")} className="flex items-center gap-3 border-b bg-card px-3 py-1.5 text-xs md:px-6">
    <Icon aria-hidden className={active ? 'size-4 shrink-0 text-primary' : 'size-4 shrink-0 text-muted-foreground'}/>
    <div className="flex flex-1 flex-wrap gap-x-3 gap-y-0.5 leading-5">
      <span role="status" className="font-semibold"><UiLabel>{notice}</UiLabel></span>
      <span className="text-muted-foreground"><UiLabel>仅共享当前考试标签页，每分钟向教师发送一张截图，保留 24 小时。</UiLabel></span>
    </div>
    <Button type="button" size="sm" variant="outline" className="max-md:min-h-11"
      onClick={phase === 'idle' ? start : () => stop('共享已停止', 'capture_stopped')}>
      <UiLabel>{active ? '停止共享' : phase === 'selecting' ? '取消共享' : '授权共享'}</UiLabel>
    </Button>
  </section>;
}
