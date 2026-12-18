'use client';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { AsyncState } from '@/components/ui/async-state';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { PageFrame, Toolbar } from '@/components/ui/workspace';
import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { formatDateTime } from '@/lib/date';
import { Camera, ShieldCheck, Timer, UserCheck, AlertTriangle, FileCheck, Play } from 'lucide-react';
import { examDeviceSupport, singlePersonDetector } from '@/features/exams/device-support';

interface Detail {
  exam: { id: number; title: string; description?: string; course_name: string; exam_type: string; time_mode: string; start_at: string; end_at?: string | null; duration: number; total_score?: number; has_subjective: boolean; grades_published: boolean; status: string; randomized: boolean };
  enroll: { allow: boolean; enroll_status: string } | null;
  proctor_config: { require_face?: boolean; capture_enabled?: boolean; max_fullscreen_exits?:number|null; allow_camera_skip?: boolean; face_detect_ms?: number; fullscreen_locked?: boolean };
  can_start: boolean;
  can_start_reason: string | null;
  existing_attempt: { status: string; deadline: string; face_verified: boolean; face_strategy: string | null } | null;
}

type FaceState = 'requesting' | 'scanning' | 'verified' | 'error';

/** 极简设备指纹（真实场景应后端结合更多因子） */
function genDeviceFp(): string {
  const ua = navigator.userAgent || '';
  const screenStr = `${window.screen.width}x${window.screen.height}x${window.screen.colorDepth}`;
  const tz = new Date().getTimezoneOffset();
  let seed = 0;
  for (const c of (ua + screenStr + tz)) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  return `fp-${seed.toString(36)}-${Date.now().toString(36)}`;
}

export default function ExamEntryPage() {
  const uiText=useUiText();
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const {data,error,refresh}=useWorkspaceData<Detail>('/api/student/exams/'+id,15000);
  const [cameraRun,retryCamera]=useState(0);
  const [face, setFace] = useState<FaceState>('requesting');
  const [cameraError, setCameraError] = useState('');
  const [starting, setStarting] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const deviceFp = useRef('');
  const [choice, setChoice] = useState<'camera' | 'skip' | null>(null);
  const optional = data?.proctor_config.allow_camera_skip === true;
  const skipped = optional && data?.existing_attempt?.face_strategy === 'skipped';
  const pending = Boolean(!error && data?.can_start && data.proctor_config.require_face && !data.existing_attempt?.face_verified && !skipped);
  const skipCamera = pending && optional && choice === 'skip';
  const needsCamera = pending && choice === 'camera';
  const detectMs = Number(data?.proctor_config?.face_detect_ms) || 1000;

  useEffect(() => {
    if (!needsCamera) return;
    const video = videoRef.current;
    if (!video) return;

    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const release = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach(track => {
        track.removeEventListener('ended', fail);
        track.stop();
      });
      video.srcObject = null;
    };
    const fail = (reason?: unknown) => {
      if (stopped) return;
      release();
      const message = reason instanceof DOMException && reason.name==='NotAllowedError'
        ? '请在浏览器中允许摄像头访问，然后重试。'
        : reason instanceof DOMException && reason.name==='NotFoundError'
          ? '未找到摄像头，请连接设备后重试。'
          : '请检查摄像头权限，并确认浏览器支持人脸检测后重试';
      setCameraError(message);
      setFace('error');
    };

    async function scan(target: HTMLVideoElement) {
      setFace('requesting');
      const Detector = singlePersonDetector();
      if (!Detector || !examDeviceSupport().camera) return fail();
      const detector = new Detector({ fastMode: true, maxDetectedFaces: 3 });
      const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      if (stopped) {
        camera.getTracks().forEach(track => track.stop());
        return;
      }
      stream = camera;
      if (!camera.getVideoTracks().some(track=>track.readyState==='live')) return fail();
      camera.getVideoTracks().forEach(track => track.addEventListener('ended', fail));
      target.srcObject = camera;
      await target.play();
      if (stopped) return;
      setFace('scanning');
      let presentSince = 0;
      const tick = async () => {
        if (stopped) return;
        try {
          const faces = await detector.detect(target);
          if (stopped) return;
          if (!camera.getVideoTracks().some(track=>track.readyState==='live')) return fail();
          if (faces.length === 1) {
            const now = performance.now();
            if (!presentSince) presentSince = now;
            if (now - presentSince >= detectMs) {
              release();
              setFace('verified');
              return;
            }
          } else presentSince = 0;
          timer = setTimeout(tick, 150);
        } catch { fail(); }
      };
      timer = setTimeout(tick, 200);
    }
    const timeout=setTimeout(fail,45000);
    window.addEventListener('pagehide',fail);
    void scan(video).catch(fail);
    return () => {
      window.removeEventListener('pagehide',fail);
      clearTimeout(timeout);
      release();
    };
  }, [needsCamera, detectMs, id, cameraRun]);

  const enter = async () => {
    if (!data || !canEnter || starting) return;
    setStarting(true);
    // App WebViews do not own a second browser tab. Keep their proctor state in this window.
    const embedded = /TracingLight(?:Desktop|Android)\//.test(navigator.userAgent);
    const win = inProgress || embedded ? null : window.open('about:blank', '_blank');
    try {
      deviceFp.current ||= genDeviceFp();
      const res = await apiFetch(`/api/student/exams/${id}/start`, { method: 'POST',signal:AbortSignal.timeout(12000), body: JSON.stringify({ device_fp: deviceFp.current, skip_camera: skipCamera, resume: inProgress }) });
      const j = await res.json();
      if (!res.ok) { toast.error(localMessage(j.error || '无法进入考试')); win?.close(); setStarting(false); return; }
      if (needsCamera && face === 'verified' && j.attempt?.face_strategy !== 'skipped') {
        const saved=await apiFetch(`/api/student/exams/${id}/face-verify`, {
          method:'POST',signal:AbortSignal.timeout(12000),body:JSON.stringify({attempt_id:j.attempt.id,single_person_detected:true}),
        });
        if (!saved.ok) throw new Error('人脸检测记录保存失败');
      }
      if (win) win.location.href = `/student/exams/${id}/take`; else window.location.assign(`/student/exams/${id}/take`);
    } catch { win?.close(); toast.error(localMessage('进入考试失败，请重试')); }
    finally { setStarting(false); }
  };

  if(error)return <AsyncState state="error" error={uiText(error)} onRetry={refresh} onBack={()=>router.push('/student/exams')}/>;
  if(!data)return <AsyncState state="loading"/>;
  const ex = data.exam;
  const submitted = data.existing_attempt && ['submitted', 'auto_submitted', 'terminated'].includes(data.existing_attempt.status);
  const inProgress=data.existing_attempt?.status==='in_progress' && (!data.proctor_config.require_face || data.existing_attempt.face_verified || skipped);

  const support=examDeviceSupport();
  const fullscreen=data.proctor_config.fullscreen_locked!==false;
  const blocked=fullscreen && !support.fullscreen;
  const checks: Array<[string,boolean]> = [];
  if (fullscreen) checks.push(['全屏作答',support.fullscreen]);
  if (data.proctor_config.require_face) checks.push(['摄像头取流',support.camera],['单人检测',support.detector]);
  if (data.proctor_config.capture_enabled) checks.push(['考试标签页共享',support.share]);
  const canEnter = data.can_start && !submitted && !blocked && (!pending || skipCamera || (needsCamera && face === 'verified'));

  return (
    <PageFrame>
      <Toolbar>
        <Button variant="outline" onClick={()=>router.push('/student/exams')}><UiLabel>返回考试列表</UiLabel></Button>
        <h1 className="min-w-0 break-all text-lg font-semibold">{ex.title}</h1>
        <span className="ms-auto text-sm text-muted-foreground">{ex.course_name}</span>
      </Toolbar>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="rounded-xl border bg-card">
          <h2 className="border-b px-4 py-3 font-semibold"><UiLabel>考试安排</UiLabel></h2>
          <dl className="divide-y px-4 text-sm">
            {[
              ['开考时间',formatDateTime(ex.start_at)],
              ['截止时间',ex.end_at?formatDateTime(ex.end_at):'按作答时长截止'],
              ['作答时长',ex.duration+' 分钟 · '+(ex.time_mode==='window'?'个人计时':'统一计时')],
              ['试卷满分',(ex.total_score??100)+' 分'],
              ['考试环境',fullscreen?'全屏作答':'普通窗口'],
              ['成绩公布','教师复核后公布'],
            ].map(([label,value])=><div key={label} className="flex justify-between gap-3 py-4">
              <dt className="text-muted-foreground"><UiLabel>{label}</UiLabel></dt><dd className="text-right font-medium tabular-nums"><UiLabel>{value}</UiLabel></dd>
            </div>)}
          </dl>
          {data.proctor_config.capture_enabled && <p className="border-t p-4 text-sm"><UiLabel>本场会请求共享考试标签页。授权后每分钟截图一次，仅本场教师可查看，保留 24 小时。你可以停止共享。</UiLabel></p>}
          {ex.description&&<p className="whitespace-pre-wrap break-all border-t p-4 text-sm">{ex.description}</p>}
        </section>
        <section className="rounded-xl border bg-card">
          <h2 className="border-b px-4 py-3 font-semibold"><UiLabel>{submitted?'交卷状态':'考前检查'}</UiLabel></h2>
          <div className="space-y-4 p-4 text-sm">
            {!submitted && checks.length>0 && (
              <div className="space-y-2 rounded-xl bg-muted/50 p-3">
                <dl className="space-y-2">
                  {checks.map(([label,supported])=><div className="flex justify-between gap-3" key={label}>
                    <dt><UiLabel>{label}</UiLabel></dt>
                    <dd className={supported?'text-muted-foreground':'font-medium text-amber-700'}>
                      <UiLabel>{supported?'支持请求':'暂不支持'}</UiLabel>
                    </dd>
                  </div>)}
                </dl>
                {blocked && <p role="alert" className="text-destructive"><UiLabel>当前设备不支持全屏</UiLabel>。<UiLabel>请换用支持全屏的浏览器后再进入考试。</UiLabel></p>}
                {data.proctor_config.require_face &&
                  <p className="text-xs leading-5 text-muted-foreground"><UiLabel>单人检测仅在本机运行，不保存或上传摄像头画面，也不核实身份。</UiLabel></p>}
                {!support.secure && (data.proctor_config.require_face || data.proctor_config.capture_enabled) &&
                  <p className="text-xs text-amber-700"><UiLabel>请使用 HTTPS 地址访问，或联系教师。</UiLabel></p>}
                {pending && !skipCamera && (!support.camera || !support.detector) &&
                  <p className="text-xs leading-5 text-amber-700"><UiLabel>{optional?'当前浏览器无法完成单人检测，可跳过摄像头。':'当前浏览器无法完成单人检测，请更换设备或联系教师。'}</UiLabel></p>}
                {data.proctor_config.capture_enabled && !support.share &&
                  <p className="text-xs leading-5 text-muted-foreground"><UiLabel>当前浏览器无法验证考试标签页，可继续答题</UiLabel></p>}
              </div>
            )}
            {data.can_start && !submitted && !inProgress && (
              <div className="space-y-4 text-center">
                {pending && optional && !needsCamera && (
                  <p role="status" className="rounded-xl bg-muted px-4 py-5 text-muted-foreground">
                    <UiLabel>{skipCamera ? '已跳过摄像头，可以进入考试。' : '本场可跳过摄像头。选择开启后，仅检测是否有单人入镜。'}</UiLabel>
                  </p>
                )}
                {needsCamera && (
                  <div className="relative mx-auto w-56 h-40 rounded-xl overflow-hidden bg-slate-900 ring-4 ring-muted">
                    <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
                    {face === 'requesting' && <p role="status" className="absolute inset-0 grid place-items-center text-sm text-white"><UiLabel>正在请求摄像头权限…</UiLabel></p>}
                    {face === 'scanning' && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
                        <div className="w-36 h-28 border-2 border-teal-300 rounded-xl animate-pulse" />
                        <div className="mt-2 text-xs"><UiLabel>请正对摄像头…</UiLabel></div>
                      </div>
                    )}
                    {face === 'verified' && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 text-white">
                        <UserCheck className="w-10 h-10 text-teal-300" />
                        <div className="mt-1 text-sm font-medium"><UiLabel>已检测到单人</UiLabel></div>
                      </div>
                    )}
                    {face === 'error' && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 text-white text-center px-3">
                        <Camera className="w-8 h-8 text-red-300" />
                        <div className="mt-1 text-xs"><UiLabel>{cameraError}</UiLabel></div>
                      </div>
                    )}
                  </div>
                )}
                {!data.proctor_config.require_face && (
                  <div className="flex items-center justify-center gap-2 text-muted-foreground"><ShieldCheck className="w-5 h-5 text-teal-500" /><UiLabel>本场无需摄像头</UiLabel></div>
                )}
                {pending && (
                  <div className="flex flex-wrap justify-center gap-2">
                    {(!needsCamera || face === 'error') && (
                      <Button variant="outline" disabled={starting} onClick={()=>{
                        setChoice('camera');
                        setFace('requesting');
                        retryCamera(n=>n+1);
                      }}><UiLabel>{needsCamera ? '重试摄像头' : '开启摄像头'}</UiLabel></Button>
                    )}
                    {optional && !skipCamera && !(needsCamera && face === 'verified') && (
                      <Button variant="secondary" disabled={starting} onClick={()=>setChoice('skip')}><UiLabel>跳过摄像头</UiLabel></Button>
                    )}
                  </div>
                )}
                <Button
                  className="bg-primary  w-full h-12 text-base"
                  disabled={!canEnter || starting}
                  onClick={enter}
                >
                  {starting ? '进入中…' : (<><ShieldCheck className="w-5 h-5 mr-2" /><UiLabel>进入考试</UiLabel></>)}
                </Button>
              </div>
            )}

            {!data.can_start && !submitted && (
              <div className="text-center py-4">
                {data.can_start_reason === 'not_started' && (<><AlertTriangle className="w-10 h-10 mx-auto text-amber-400 mb-2" /><p className="text-muted-foreground"><UiLabel>考试尚未开始，开考时间：</UiLabel>{formatDateTime(ex.start_at)}</p></>)}
                {(data.can_start_reason === 'closed' && <><Timer className="w-10 h-10 mx-auto text-slate-300 mb-2" /><p className="text-muted-foreground"><UiLabel>考试已过截止时间</UiLabel></p></>)}
              </div>
            )}

            {inProgress && data.can_start && !submitted && (
              <div className="text-center">
                <Badge className="bg-teal-100 text-teal-700 mb-3"><UiLabel>作答中</UiLabel></Badge>
                {skipped && <p className="mb-2 text-muted-foreground"><UiLabel>已跳过摄像头</UiLabel></p>}
                <p className="text-muted-foreground text-sm"><UiLabel>继续后将恢复已保存的作答，截止时间为</UiLabel> {formatDateTime(data.existing_attempt?.deadline)}</p>
                <Button disabled={starting || !canEnter} className="bg-primary mt-4" onClick={enter}><Play className="w-4 h-4 mr-1.5" /><UiLabel>继续作答</UiLabel></Button>
              </div>
            )}

            {submitted && (
              <div className="text-center">
                <FileCheck className="w-10 h-10 mx-auto text-emerald-500 mb-2" />
                <p className="font-medium text-foreground"><UiLabel>你已交卷</UiLabel></p>
                <p className="text-sm text-muted-foreground mt-1"><UiLabel>{ex.grades_published ? '成绩已公布' : '等待成绩公布'}</UiLabel></p>
                {ex.grades_published && <Button className="bg-primary mt-4" onClick={() => router.push(`/student/exams/${id}/result`)}><UiLabel>查看成绩</UiLabel></Button>}
              </div>
            )}
          </div>
        </section>
      </div>
    </PageFrame>
  );
}
