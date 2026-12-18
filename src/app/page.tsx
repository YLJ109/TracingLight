"use client";

import { Label as UiLabel, useUiText, rememberLanguage } from '@/i18n/locale';
import { apiFetch } from '@/lib/api-fetch';
import { useState, useEffect, useRef } from "react";
import Image from 'next/image';
import styles from './login.module.css';

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ArrowRight, CheckCircle2, CircleAlert, Eye, EyeOff, LockKeyhole, RefreshCw, ShieldCheck, UserRound, Users } from "lucide-react";

import type { DemoUser } from '@/lib/demo-accounts';

type AvailableDemo = DemoUser & { password: string };

const levelColors: Record<string, string> = {
  "全优层": "bg-yellow-100 text-yellow-700",
  "学霸层": "bg-blue-100 text-blue-700",
  "勤奋中等层": "bg-amber-100 text-amber-700",
  "提升层": "bg-red-100 text-red-700",
};

function generateCaptcha(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

export default function LoginPage() {
  const uiText=useUiText();
  const [activeTab, setActiveTab] = useState<DemoUser["role"]>("student");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [captchaInput, setCaptchaInput] = useState("");
  const [captchaCode, setCaptchaCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [demoUsers, setDemoUsers] = useState<AvailableDemo[]>([]);
  const [selectedUser, setSelectedUser] = useState<AvailableDemo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const hasInteracted = useRef(false);

  useEffect(() => {
    const code = generateCaptcha();
    setCaptchaCode(code);
    const controller = new AbortController();
    const loadDemo = async () => {
      try {
        const response = await fetch('/api/auth/login', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) return;
        const data = await response.json() as { users: AvailableDemo[] };
        if (controller.signal.aborted || !Array.isArray(data.users) || !data.users.length) return;
        setDemoUsers(data.users);
        const firstStudent = data.users.find(user => user.role === 'student');
        if (!firstStudent || hasInteracted.current) return;
        setSelectedUser(firstStudent);
        setUsername(firstStudent.username);
        setPassword(firstStudent.password);
        setCaptchaInput(code);
      } catch {
        // A failed demo catalog request leaves personal login available.
      }
    };
    void loadDemo();
    return () => controller.abort();
  }, []);

  const handleLogin = async () => {
    if (loading) return;
    setError("");
    if (!username.trim() || !password.trim()) {
      setError("请输入账号和密码");
      return;
    }
    if (captchaInput !== captchaCode) {
      setError("验证码错误");
      setCaptchaCode(generateCaptcha());
      setCaptchaInput("");
      return;
    }

    setLoading(true);
    try {
      const loginResp = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: username.trim(), password: password.trim() }),
      });
      const loginData = await loginResp.json();

      if (!loginResp.ok || !loginData.success) {
        setError(loginData.error || "登录失败");
        setLoading(false);
        return;
      }

      const { user } = loginData;
      rememberLanguage(user.ui_locale);

      // 会话安全：JWT 已由服务端写入 httpOnly cookie，不再存入 localStorage。
      // 这里仅缓存低敏用户元数据供前端同步展示（侧边栏/守卫等）。
      localStorage.setItem(
        "tracinglight_user",
        JSON.stringify({
          id: user.id,
          username: user.username,
          real_name: user.real_name || "",
          role: user.role || "student",
          student_level: user.student_level || null,
          class_id: user.class_id || null,
        })
      );

      const role = user.role;
      if (!role) {
        setError("用户信息不完整，请联系管理员");
        setLoading(false);
        return;
      }

      const rolePath: Record<string, string> = { teacher: "/teacher", student: "/student", admin: "/admin", assistant:"/ta" };
      window.location.href = rolePath[role] || "/student";
    } catch {
      setError("登录失败，请检查网络连接");
      setLoading(false);
    }
  };

  const handleSelectUser = (user: AvailableDemo) => {
    setShowPassword(false);
    setError("");
    setUsername(user.username);
    setPassword(user.password);
    setSelectedUser(user);
    setCaptchaInput(captchaCode);
    setActiveTab(user.role);
    setSheetOpen(false);
  };

  const filterUsers = demoUsers.filter(user => user.role === activeTab);

  return (
    <main className={styles.page}>
      <div aria-hidden="true" className={styles.scene}>
        <Image src="/login-campus.png" alt="" fill priority sizes="(max-width: 899px) 165vw, 100vw"/>
      </div>
      <div className={styles.brand}>
        <img src="/logo.png" alt="" className="size-9 rounded-full min-[900px]:size-14"/>
        <span className="text-xl font-bold tracking-wide min-[900px]:text-[28px]"><UiLabel>溯光</UiLabel></span>
        <span className="text-sm font-semibold tracking-tight min-[900px]:text-xl">TracingLight</span>
      </div>
      <section className={styles.panel} aria-labelledby="login-heading">
        <h1 id="login-heading" className="mb-4 text-2xl font-bold tracking-tight min-[900px]:mb-6 min-[900px]:text-[28px]"><UiLabel>登录教学平台</UiLabel></h1>
        <div role="group" aria-label={uiText("选择身份")} className="mb-4 flex rounded-full bg-muted p-1 min-[900px]:mb-6">
          {([
            ['student', '学生端'],
            ['teacher', '教师端'],
            ['assistant', '助教端'],
            ['admin', '管理端'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              aria-pressed={activeTab === key}
              disabled={loading}
              onClick={() => {
                hasInteracted.current = true;
                const demoUser = demoUsers.find(user => user.role === key);
                if (demoUser) handleSelectUser(demoUser);
                else setActiveTab(key);
              }}
              className="h-11 flex-1 rounded-full text-sm font-medium text-muted-foreground transition-colors hover:text-primary aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:text-primary aria-pressed:shadow-sm"
            >
              <UiLabel>{label}</UiLabel>
            </button>
          ))}
        </div>

        <form className="space-y-3 min-[900px]:space-y-4" onFocus={()=>{hasInteracted.current=true;}} onSubmit={e=>{e.preventDefault();void handleLogin();}}>
          <div>
            <Label htmlFor="username"><UiLabel>账号</UiLabel></Label>
            <div className="relative mt-1.5">
              <UserRound aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground"/>
              <Input
                id="username" autoComplete="username" value={username}
                disabled={loading} className="h-11 pl-10" placeholder={uiText("输入账号")}
                onChange={e=>{setUsername(e.target.value);setSelectedUser(null);}}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="password"><UiLabel>密码</UiLabel></Label>
            <div className="relative mt-1.5">
              <LockKeyhole aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground"/>
              <Input
                id="password" autoComplete="current-password" type={showPassword ? "text" : "password"}
                value={password} disabled={loading} className="h-11 pl-10 pr-11" placeholder={uiText("输入密码")}
                onChange={e=>{setPassword(e.target.value);setSelectedUser(null);}}
              />
              <button type="button" aria-label={uiText(showPassword ? "隐藏密码" : "显示密码")}
                onClick={()=>setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 grid size-11 place-items-center rounded-xl text-muted-foreground hover:text-primary">
                {showPassword ? <EyeOff className="size-[18px]"/> : <Eye className="size-[18px]"/>}
              </button>
            </div>
          </div>
          <div>
            <Label htmlFor="captcha"><UiLabel>验证码</UiLabel></Label>
            <div className="mt-1.5 flex gap-2.5">
              <div className="relative min-w-0 flex-1">
                <ShieldCheck aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground"/>
                <Input
                  id="captcha" autoComplete="off" value={captchaInput} maxLength={4}
                  onChange={e=>setCaptchaInput(e.target.value.toUpperCase())}
                  disabled={loading} className="h-11 pl-10 tracking-wider placeholder:tracking-normal" placeholder={uiText("输入验证码")}
                />
              </div>
              <button type="button" aria-label={uiText("刷新验证码")} disabled={loading}
                onClick={()=>{
                  const code=generateCaptcha();
                  setCaptchaCode(code);
                  setCaptchaInput(demoUsers.length ? code : "");
                  setError("");
                }}
                className="flex h-11 min-w-[104px] items-center justify-center gap-2 rounded-xl bg-accent px-3 font-mono text-lg font-bold tracking-[0.18em] text-accent-foreground hover:bg-accent/80">
                {captchaCode}<RefreshCw className="size-4"/>
              </button>
            </div>
          </div>
          {error && (
            <div role="alert" className="flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
              <CircleAlert className="size-4 shrink-0"/><UiLabel>{error}</UiLabel>
            </div>
          )}
          <div className="pt-2">
            <Button type="submit" disabled={loading || !captchaCode} className="h-12 w-full rounded-full text-base font-semibold">
              {loading ? uiText('登录中…') : <><UiLabel>登录</UiLabel><ArrowRight className="size-[18px]"/></>}
            </Button>
          </div>
        </form>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-1 text-xs text-muted-foreground sm:mt-4 sm:text-sm">
          {selectedUser ? (
            <button type="button" disabled={loading} className="min-h-11 hover:text-primary" onClick={()=>{
              setSelectedUser(null);
              setUsername("");
              setPassword("");
              setShowPassword(false);
              setError("");
              document.getElementById('username')?.focus();
            }}><UiLabel>使用个人账号</UiLabel></button>
          ) : <span><UiLabel>使用个人账号登录</UiLabel></span>}
          {demoUsers.length > 0 && <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetTrigger asChild>
              <button disabled={loading} className="flex min-h-11 items-center gap-1.5 text-primary hover:underline">
                <Users className="w-4 h-4" />
                <span className="font-medium"><UiLabel>切换演示账号</UiLabel></span>
                <span className="text-xs text-primary bg-accent px-1.5 py-0.5 rounded-md">
                  {filterUsers.length}
                </span>
              </button>
            </SheetTrigger>
            <SheetContent side="left" className="w-full max-w-[380px] sm:max-w-[380px] flex flex-col overflow-y-auto">
              <SheetHeader className="flex-shrink-0">
                <SheetTitle><UiLabel>切换演示用户</UiLabel></SheetTitle>
              </SheetHeader>
              <div className="space-y-1 overflow-y-auto flex-1 min-h-0 px-3 pb-6">
                {filterUsers.map((user) => (
                  <button
                    key={user.username}
                    onClick={() => handleSelectUser(user)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all text-left ${
                      selectedUser?.username === user.username
                        ? "bg-accent border border-primary/20"
                        : "hover:bg-muted border border-transparent"
                    }`}
                  >
                    <div className="w-9 h-9 rounded-full bg-primary flex items-center justify-center text-white text-sm font-medium shrink-0">
                      {user.real_name.charAt(0)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-foreground truncate">
                        {user.real_name}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">{user.username}</div>
                    </div>
                    {user.level && (
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full ${levelColors[user.level] || "bg-slate-100 text-slate-600"}`}
                      >
                        <UiLabel>{user.level}</UiLabel>
                      </span>
                    )}
                    {selectedUser?.username === user.username && (
                      <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                    )}
                  </button>
                ))}
              </div>
            </SheetContent>
          </Sheet>}
        </div>
      </section>
    </main>
  );
}
