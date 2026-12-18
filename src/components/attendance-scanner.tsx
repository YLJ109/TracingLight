'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ScanQrCode } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label, useUiText } from '@/i18n/locale';
import { scannedAttendanceCode } from '@/lib/classroom';

interface Props {
  sessionId: number;
  disabled: boolean;
  onCode: (code: string) => void;
}

export function AttendanceScanner({ sessionId, disabled, onCode }: Props) {
  const ui = useUiText();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const preview = useRef<HTMLVideoElement>(null);
  const accept = useEffectEvent((code: string) => {
    onCode(code);
    setOpen(false);
  });

  useEffect(() => {
    if (!open || error) return;
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    const stop = () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(timeout);
      stream?.getTracks().forEach(track => track.stop());
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', close);
    };
    const close = () => {
      stop();
      setOpen(false);
    };
    const hide = () => { if (document.hidden) close(); };
    const fail = (message = '无法扫码，请手动输入六位码') => {
      if (stopped) return;
      stop();
      setError(message);
    };
    const timeout = window.setTimeout(() => fail(), 45000);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', close);

    async function start() {
      const { default: decode } = await import('jsqr');
      if (stopped) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } }, audio: false,
      });
      // A permission prompt can outlive the dialog.
      if (stopped) return stop();
      const video = preview.current;
      if (!video) return fail();
      stream.getVideoTracks()[0]?.addEventListener('ended', () => fail(), { once: true });
      video.srcObject = stream;
      await video.play();
      if (stopped) return;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return fail();
      const scan = () => {
        if (stopped) return;
        try {
          if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
            const side = Math.min(video.videoWidth, video.videoHeight);
            const size = Math.min(side, 480);
            if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
            ctx.drawImage(video, (video.videoWidth-side)/2, (video.videoHeight-side)/2, side, side, 0, 0, size, size);
            const qr = decode(ctx.getImageData(0, 0, size, size).data, size, size, { inversionAttempts:'dontInvert' });
            if (qr) {
              const code = scannedAttendanceCode(qr.data, window.location.origin, sessionId);
              if (!code) return fail('请扫描本次签到的二维码');
              stop();
              return accept(code);
            }
          }
          timer = window.setTimeout(scan, 250);
        } catch {
          fail();
        }
      };
      scan();
    }
    void start().catch(() => fail());
    return stop;
  }, [open, error, sessionId]);

  return <Dialog open={open} onOpenChange={value => { setError(''); setOpen(value); }}>
    <DialogTrigger asChild>
      <Button type="button" variant="outline" size="icon" disabled={disabled}
        aria-label={ui('扫码签到')} title={ui('扫码签到')}><ScanQrCode /></Button>
    </DialogTrigger>
    <DialogContent className="sm:max-w-sm">
      <DialogTitle><Label>扫码签到</Label></DialogTitle>
      <DialogDescription><Label>对准教师的二维码，填入后请确认签到。画面仅在本机处理。</Label></DialogDescription>
      {error ? <>
        <p role="alert" className="text-sm text-destructive"><Label>{error}</Label></p>
        <Button type="button" onClick={() => setError('')}><Label>重试</Label></Button>
      </> : <video ref={preview} muted playsInline className="aspect-square w-full rounded-xl bg-black object-cover" />}
    </DialogContent>
  </Dialog>;
}
