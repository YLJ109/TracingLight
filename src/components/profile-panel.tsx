'use client';

import { LanguagePreference } from '@/i18n/language-switcher';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Cropper from 'react-easy-crop';
import 'react-easy-crop/react-easy-crop.css';
import { Slider } from '@/components/ui/slider';
import {
  User, Camera, KeyRound, ChevronRight,
  Loader2, Shield, LogOut, RotateCw, ZoomIn,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { signOut, setUserAvatar } from '@/lib/auth-helper';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';

interface AccountData {
  user: {
    id: number;
    username: string;
    real_name: string;
    role: string;
    student_level: string | null;
    avatar_url: string | null;
    created_at: string;
  };
  className: string | null;
  advisor: Array<{ id: number; name: string; username: string }>;
  stats: null | {
    completedAssignments: number;
    totalErrors: number;
    masteredErrors: number;
    avgScore: number;
  };
}

const ROLE_LABEL: Record<string, string> = {
  student: '学生',
  teacher: '教师',
  admin: '管理员',
  assistant: '助教',
};

const LEVEL_LABEL: Record<string, string> = {
  top: '学霸层',
  medium: '勤奋中等层',
  weak: '提升层',
};

export default function ProfilePanel({ role }: { role: 'student' | 'teacher' | 'admin' | 'assistant' }) {
  const uiText=useUiText();
  const isStudent = role === 'student';
  const [data, setData] = useState<AccountData | null>(null);
  const [loading, setLoading] = useState(true);

  // 编辑资料
  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState('');
  const [level, setLevel] = useState<string>('medium');
  const [savingInfo, setSavingInfo] = useState(false);

  // 修改密码
  const [pwdOpen, setPwdOpen] = useState(false);
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  // 头像上传（含裁剪）
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<{ x: number; y: number; width: number; height: number } | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch('/api/account')
      .then((r) => r.json())
      .then((json) => {
        if (json.success && json.data) {
          setData(json.data);
          setName(json.data.user.real_name);
          setLevel(json.data.user.student_level || 'medium');
          // 若 DB 头像与会话不一致，同步到会话并广播，保证侧栏头像一致
          if (json.data.user.avatar_url) setUserAvatar(json.data.user.avatar_url);
        }
      })
      .catch(() => toast.error(localMessage('加载个人信息失败')))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const saveInfo = async () => {
    const n = name.trim();
    if (n.length < 2 || n.length > 20) { toast.error(localMessage('姓名长度须在 2-20 个字符之间')); return; }
    setSavingInfo(true);
    try {
      const res = await apiFetch('/api/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ real_name: n, student_level: isStudent ? level : undefined }),
      });
      const d = await res.json();
      if (!d.success) { toast.error(localMessage(d.error || '保存失败')); return; }
      setData((prev) => prev ? { ...prev, user: { ...prev.user, real_name: d.user.real_name, student_level: d.user.student_level } } : prev);
      setEditOpen(false);
      toast.success(localMessage('资料已更新'));
      // 刷新侧栏用户名（下次进入生效）
    } catch { toast.error(localMessage('网络错误，请重试')); }
    finally { setSavingInfo(false); }
  };

  const changePassword = async () => {
    if (newPwd.length < 6) { toast.error(localMessage('新密码至少 6 位')); return; }
    if (newPwd !== confirmPwd) { toast.error(localMessage('两次输入的新密码不一致')); return; }
    setChangingPwd(true);
    try {
      const res = await apiFetch('/api/account/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ old_password: oldPwd, new_password: newPwd }),
      });
      const d = await res.json();
      if (!d.success) { toast.error(localMessage(d.error || '修改失败')); return; }
      toast.success(localMessage('密码修改成功，请重新登录'));
      setPwdOpen(false);
      setTimeout(() => signOut(), 600);
    } catch { toast.error(localMessage('网络错误，请重试')); }
    finally { setChangingPwd(false); }
  };

  const onPickAvatar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) { toast.error(localMessage('仅支持图片格式')); return; }
    if (file.size > 10 * 1024 * 1024) { toast.error(localMessage('图片大小不能超过 10MB')); return; }
    const reader = new FileReader();
    reader.onload = () => {
      setCropSrc(reader.result as string);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setCroppedAreaPixels(null);
      setCropOpen(true);
    };
    reader.readAsDataURL(file);
    if (fileRef.current) fileRef.current.value = '';
  };

  /** 把选中的裁剪区域绘制成 512×512 的方形 PNG Blob */
  const getCroppedBlob = async (src: string, pixelCrop: { x: number; y: number; width: number; height: number }): Promise<Blob> => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = src;
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('图片加载失败')); });
    const SIZE = 512;
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 不可用');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.drawImage(image, pixelCrop.x, pixelCrop.y, pixelCrop.width, pixelCrop.height, 0, 0, SIZE, SIZE);
    return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('导出失败'))), 'image/png'));
  };

  const confirmCropAndUpload = async () => {
    if (!cropSrc || !croppedAreaPixels) { toast.error(localMessage('请先选择头像区域')); return; }
    setUploadingAvatar(true);
    try {
      const blob = await getCroppedBlob(cropSrc, croppedAreaPixels);
      const fd = new FormData();
      fd.append('file', blob, 'avatar.png');
      const res = await apiFetch('/api/account/upload-avatar', { method: 'POST', body: fd });
      const d = await res.json();
      if (!d.success) { toast.error(localMessage(d.error || '上传失败')); return; }
      setData((prev) => prev ? { ...prev, user: { ...prev.user, avatar_url: d.avatar_url } } : prev);
      setUserAvatar(d.avatar_url); // 同步侧栏/布局头像
      toast.success(localMessage('头像已更新'));
      setCropOpen(false);
      setCropSrc(null);
    } catch { toast.error(localMessage('网络错误，请重试')); }
    finally { setUploadingAvatar(false); }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const u = data?.user;
  if(!data) return <Card className="items-center py-12"><p role="alert"><UiLabel>个人资料加载失败</UiLabel></p><Button onClick={load}><UiLabel>重试</UiLabel></Button></Card>;
  const avatarSrc = u?.avatar_url;
  const statCards = [
    {label:'已公布作业',value:data?.stats?.completedAssignments??0},
    {label:'作业得分率',value:data.stats?.completedAssignments?data.stats.avgScore+'%':'—'},
    {label:'错题总数',value:data?.stats?.totalErrors??0},
    {label:'已掌握错题',value:data?.stats?.masteredErrors??0},
  ];

  return (
    <div className={isStudent?'mx-auto max-w-5xl space-y-4':'space-y-4'}>
      {/* 基础信息卡 */}
      <Card className="py-0">
        <CardContent className="p-4">
          <div className={isStudent?'grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]':'flex flex-col items-center gap-4 sm:flex-row'}>
            <div className="relative shrink-0">
              <div className="size-16">
                {avatarSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarSrc} alt={uiText("头像")} className="w-full h-full rounded-xl object-cover" />
                ) : (
                  <div className="w-full h-full rounded-xl bg-primary flex items-center justify-center text-white text-3xl font-bold">
                    {u?.real_name[0] || '?'}
                  </div>
                )}
              </div>
              <button
                onClick={() => fileRef.current?.click()}
                className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-white border border-slate-200 shadow-md flex items-center justify-center text-slate-500 hover:text-primary hover:border-primary/25 transition-colors"
                disabled={uploadingAvatar}
                title={uiText("更换头像")}
              >
                {uploadingAvatar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              </button>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={onPickAvatar} />
            </div>
            <div className={isStudent?'min-w-0 [overflow-wrap:anywhere]':'text-center sm:text-left flex-1 min-w-0'}>
              <div className={isStudent?'flex flex-wrap items-center gap-2':'flex items-center justify-center sm:justify-start gap-2'}>
                <h2 className="text-xl font-bold text-slate-800">{u?.real_name}</h2>
                {u?.student_level && (
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border-0 ${
                    u.student_level === 'top' ? 'level-top' : u.student_level === 'medium' ? 'level-medium' : 'level-weak'
                  }`}>
                    <UiLabel>{LEVEL_LABEL[u.student_level]}</UiLabel>
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground mt-0.5">@{u?.username} · <UiLabel>{ROLE_LABEL[u?.role || ''] || u?.role}</UiLabel> {data?.className ? `· ${data.className}` : ''}</p>
              <p className={isStudent?"mt-1 text-xs text-muted-foreground":"text-xs text-slate-300 mt-1"}><UiLabel>{u?.created_at ? `注册于 ${(u.created_at || '').slice(0, 10)}` : ''}</UiLabel></p>
            </div>
            <div className={isStudent?'col-span-2 grid grid-cols-2 gap-2 sm:col-span-1 [&_button]:min-h-9 [&_button]:text-sm max-md:[&_button]:min-h-11':'flex gap-2 shrink-0 pt-2 sm:pt-0'}>
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)} className="text-xs">
                <User className="w-3.5 h-3.5 mr-1" /> <UiLabel>编辑资料</UiLabel>
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPwdOpen(true)} className="text-xs">
                <KeyRound className="w-3.5 h-3.5 mr-1" /> <UiLabel>修改密码</UiLabel>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <LanguagePreference/>
      {isStudent ? (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Link href="/student/overview" className="rounded-xl border bg-card p-4 shadow-xs transition-colors hover:border-primary/40">
            <h3 className="-mx-4 -mt-4 flex min-h-14 items-center gap-2 rounded-t-xl bg-primary/5 px-4 text-base font-semibold">
              <FeatureIcon name="trends" className="size-6"/><UiLabel>我的学情</UiLabel>
              <span className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-primary"><UiLabel>查看详情</UiLabel><ChevronRight className="size-4"/></span>
            </h3>
            {data.stats && <dl className="grid grid-cols-2 gap-y-4 border-t pt-4 sm:grid-cols-4">
              {statCards.map(item=><div key={item.label}>
                <dt className="text-xs text-muted-foreground"><UiLabel>{item.label}</UiLabel></dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums">{item.value}</dd>
              </div>)}
            </dl>}
          </Link>
          <section className="rounded-xl border bg-card px-4 py-3 shadow-xs">
            <h3 className="-mx-4 -mt-3 flex min-h-14 items-center gap-2 rounded-t-xl bg-muted/40 px-4 font-semibold">
              <FeatureIcon name="people" className="size-6"/><UiLabel>指导教师</UiLabel>
            </h3>
            {data.advisor.length>0 ? <ul className="divide-y border-t">
              {data.advisor.map(teacher=><li key={teacher.id}
                className="flex flex-wrap items-center justify-between gap-x-3 py-3 text-sm [overflow-wrap:anywhere]">
                <span className="font-medium">{teacher.name}</span>
                <span className="text-muted-foreground">@{teacher.username}</span>
              </li>)}
            </ul> : <p className="py-3 text-sm text-muted-foreground"><UiLabel>暂无指导教师信息</UiLabel></p>}
          </section>
        </div>
      ) : (
        <div className="grid gap-4">
        <Card className="py-0">
          <CardContent className="p-4">
            <h3 className="text-sm font-semibold text-slate-700 mb-4 flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-primary" /> <UiLabel>账户信息</UiLabel>
            </h3>
            <div className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
              <div className="flex justify-between items-center py-2 border-b border-slate-50">
                <span className="text-muted-foreground"><UiLabel>用户名</UiLabel></span>
                <span className="text-slate-700 font-medium">{u?.username}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-slate-50">
                <span className="text-muted-foreground"><UiLabel>姓名</UiLabel></span>
                <span className="text-slate-700 font-medium">{u?.real_name}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-slate-50">
                <span className="text-muted-foreground"><UiLabel>身份</UiLabel></span>
                <span className="text-slate-700 font-medium"><UiLabel>{ROLE_LABEL[u?.role || ''] || u?.role}</UiLabel></span>
              </div>
              <div className="flex justify-between items-center py-2">
                <span className="text-muted-foreground"><UiLabel>注册时间</UiLabel></span>
                <span className="text-slate-700 font-medium">{u?.created_at ? (u.created_at || '').slice(0, 10) : '-'}</span>
              </div>
            </div>
          </CardContent>
        </Card>
        </div>
      )}

      <div className="flex justify-end">
        <Button variant="ghost" size="sm" className={isStudent?"min-h-11 text-sm text-muted-foreground hover:text-destructive":"text-xs text-muted-foreground hover:text-red-500"} onClick={() => signOut()}>
          <LogOut className="w-3.5 h-3.5 mr-1" /> <UiLabel>退出登录</UiLabel>
        </Button>
      </div>

      {/* 编辑资料对话框 */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle><UiLabel>编辑资料</UiLabel></DialogTitle>
            <DialogDescription><UiLabel>更新你的个人基本信息</UiLabel></DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700"><UiLabel>姓名</UiLabel></label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={uiText("请输入姓名")} maxLength={20} />
            </div>
            {isStudent && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-slate-700"><UiLabel>学生层级</UiLabel></label>
                <div className="grid grid-cols-3 gap-2">
                  {(['top', 'medium', 'weak'] as const).map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => setLevel(lv)}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                        level === lv ? 'border-primary/25 bg-primary/10 text-primary' : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      <UiLabel>{LEVEL_LABEL[lv]}</UiLabel>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}><UiLabel>取消</UiLabel></Button>
            <Button onClick={saveInfo} disabled={savingInfo}>
              {savingInfo && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} <UiLabel>保存</UiLabel>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 修改密码对话框 */}
      <Dialog open={pwdOpen} onOpenChange={setPwdOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle><UiLabel>修改密码</UiLabel></DialogTitle>
            <DialogDescription><UiLabel>修改后将退出登录，请使用新密码重新登录</UiLabel></DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700"><UiLabel>当前密码</UiLabel></label>
              <Input type="password" value={oldPwd} onChange={(e) => setOldPwd(e.target.value)} placeholder={uiText("请输入当前密码")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700"><UiLabel>新密码</UiLabel></label>
              <Input type="password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} placeholder={uiText("至少 6 位")} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700"><UiLabel>确认新密码</UiLabel></label>
              <Input type="password" value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} placeholder={uiText("再次输入新密码")} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPwdOpen(false)}><UiLabel>取消</UiLabel></Button>
            <Button onClick={changePassword} disabled={changingPwd}>
              {changingPwd && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} <UiLabel>确认修改</UiLabel>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 裁剪头像对话框 */}
      <Dialog open={cropOpen} onOpenChange={(o) => { if (!uploadingAvatar) setCropOpen(o); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle><UiLabel>裁剪头像</UiLabel></DialogTitle>
            <DialogDescription><UiLabel>拖动图片调整位置，滚动/滑条缩放，将以 1:1 方形裁剪</UiLabel></DialogDescription>
          </DialogHeader>
          <div className="relative h-80 w-full overflow-hidden rounded-xl bg-slate-100 border border-slate-200">
            {cropSrc && (
              <Cropper
                image={cropSrc}
                crop={crop}
                zoom={zoom}
                aspect={1}
                cropShape="rect"
                showGrid={false}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onCropComplete={(_area, areaPixels) => setCroppedAreaPixels(areaPixels)}
              />
            )}
          </div>
          <div className="flex items-center gap-3 px-1">
            <ZoomIn className="w-4 h-4 text-muted-foreground shrink-0" />
            <Slider
              min={1}
              max={3}
              step={0.01}
              value={[zoom]}
              onValueChange={(v) => setZoom(v[0] ?? 1)}
              className="flex-1"
            />
            <RotateCw className="w-4 h-4 text-muted-foreground shrink-0" />
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={uploadingAvatar} onClick={() => { setCropOpen(false); setCropSrc(null); }}><UiLabel>取消</UiLabel></Button>
            <Button onClick={confirmCropAndUpload} disabled={uploadingAvatar || !croppedAreaPixels}>
              {uploadingAvatar ? <><Loader2 className="w-4 h-4 mr-1 animate-spin" /> <UiLabel>上传中…</UiLabel></> : '确认上传'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}