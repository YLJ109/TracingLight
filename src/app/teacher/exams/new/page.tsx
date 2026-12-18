'use client';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { groupQuestionsBySection } from '@/lib/question-order';
import { allocateScores } from '@/lib/score-allocator';
import { PageFrame, SearchField } from '@/components/ui/workspace';
import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';
import { useCurrentUser } from '@/lib/auth-helper';
import { apiFetch } from '@/lib/api-fetch';
import { SetActiveNav } from '@/components/app-shell';
import { questionTypeLabel, difficultyLabel } from '@/lib/labels';
import { Plus, X, RefreshCw, Briefcase } from 'lucide-react';
import { PaperBuilder } from '@/features/exams/paper-builder';
import type { PaperTemplate } from '@/features/exams/assemble-paper';
import { BackButton } from '@/components/ui/back-button';

interface Course { id: number; name: string; class_id: number | null; }
interface Cls { id: number; name: string; }
interface QBQuestion { id: number; question_type: string; difficulty: string; content: string; options?: Array<{ key: string; text: string }>; default_score?: number; knowledge_point_name?: string; }

// 题库列表排序：先按题型分组次序，再按难度（简单→中等→困难）
const BANK_TYPE_ORDER: Record<string, number> = {
  single_choice: 0, multi_choice: 1, multiple_choice:1, choice_single: 0, choice_multiple: 1,
  judgment: 2, fill_blank: 3, short_answer: 4, essay: 5,
  programming: 6, code: 6, attachment: 7,
};
const BANK_DIFF_WEIGHT: Record<string, number> = { easy: 0, medium: 1, hard: 2 };
const sortBankByTypeThenDifficulty = (a: QBQuestion, b: QBQuestion) =>
  (BANK_TYPE_ORDER[a.question_type] ?? 99) - (BANK_TYPE_ORDER[b.question_type] ?? 99) ||
  (BANK_DIFF_WEIGHT[a.difficulty] ?? 1) - (BANK_DIFF_WEIGHT[b.difficulty] ?? 1) ||
  a.id - b.id;

/** 客观题选项预览：「A. … B. …」方便选题时直接核对答案项 */
const OBJ_PREVIEW = ['single_choice', 'multiple_choice', 'multi_choice', 'judgment'];
const optionPreview = (q: QBQuestion, max = 4) =>
  OBJ_PREVIEW.includes(q.question_type) && q.options?.length
    ? q.options.slice(0, max).map((o) => `${o.key}. ${o.text}`).join('　')
    : '';

export default function NewExamPage() {
  const uiText=useUiText();
  const { user, loading: authLoading } = useCurrentUser();
  const router = useRouter();
  const [courses, setCourses] = useState<Course[]>([]);
  const [classes, setClasses] = useState<Cls[]>([]);
  const [bank, setBank] = useState<QBQuestion[]>([]);
  const [templates,setTemplates]=useState<PaperTemplate[]>([]);
  const [customRoster,setCustomRoster]=useState(false);
  const [bankLoading, setBankLoading] = useState(false);
  const [selected, setSelected] = useState<QBQuestion[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    title: '', description: '', exam_type: 'unit', course_id: 0,
    class_ids: [] as number[], time_mode: 'fixed',
    start_at: '', end_at: '', duration: 60, auto_submit: true, allow_resubmit: false,
    publish_mode: 'manual', publish_at: '', randomized: true,
    require_face: true, allow_camera_skip: false, fullscreen_locked: true,
    max_fullscreen_exits: 3 as number | null, capture_enabled:false,
    max_switch: 3, disable_copy: true, disable_paste: true, disable_devtools: true,
    disable_zoom: true, watermark: true,
  });

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== 'teacher') { window.location.href = '/'; return; }
    apiFetch('/api/teacher/classes').then((r) => r.json()).then((j) => {
      setCourses(j.courses || []);
      setClasses(j.classes || []);
      if ((j.courses || []).length) setForm((f) => ({ ...f, course_id: j.courses[0].id }));
      // 默认选中该课程对应班级
      if (j.courses?.[0]?.class_id) setForm((f) => ({ ...f, class_ids: [j.courses[0].class_id] }));
    }).catch(()=>toast.error(localMessage('班级加载失败，请刷新页面')));
  }, [user, authLoading]);

  const [keyword,setKeyword]=useState('');
  const [bankError,setBankError]=useState(false);
  const [revision,setRevision]=useState(0);
  const loadBank=()=>setRevision(n=>n+1);
  useEffect(()=>{
    if (!form.course_id)return;
    const controller=new AbortController();
    setBankLoading(true);
    setBankError(false);
    apiFetch('/api/teacher/exams/question-bank?course_id='+form.course_id,{signal:controller.signal})
      .then(async res=>{
        if(!res.ok)throw new Error();
        const payload=await res.json();
        if(controller.signal.aborted)return;
        const fresh:QBQuestion[]=payload.questions??[];
        setBank(fresh);
        setTemplates(payload.templates??[]);
        setCustomRoster(payload.customRoster===true);
        if(payload.customRoster) {
          const cls=courses.find(c=>c.id===form.course_id)?.class_id;
          setForm(prev=>({...prev,class_ids:cls?[cls]:[]}));
        }
        const currentBank=new Map(fresh.map(q=>[q.id,q]));
        setSelected(prev=>prev.flatMap(q=>currentBank.get(q.id)??[]));
      }).catch(()=>{if(!controller.signal.aborted)setBankError(true);})
      .finally(()=>{if(!controller.signal.aborted)setBankLoading(false);});
    return ()=>controller.abort();
  },[form.course_id,revision,courses]);
  const matches=bank.filter(q=>[q.content,questionTypeLabel(q.question_type),q.knowledge_point_name].join(' ').toLowerCase().includes(keyword.trim().toLowerCase()));

  const toggleSelect = (q: QBQuestion) => {
    setSelected((prev) => prev.some((x) => x.id === q.id) ? prev.filter((x) => x.id !== q.id) : [...prev, q]);
  };

  const addBank = (q: QBQuestion) => setSelected((prev) => prev.some((x) => x.id === q.id) ? prev : [...prev, q]);
  const removeQ = (id: number) => setSelected((prev) => prev.filter((x) => x.id !== id));



  // 已选题分区：客观题在上、主观题在下（连续编号）
  const selectedSections=useMemo(()=>groupQuestionsBySection(selected),[selected]);
  const {scores,total:totalScore}=allocateScores(selectedSections.flatMap(s=>s.items));
  const selectedNum = useMemo(() => {
    const map: Record<number, number> = {};
    let n = 1;
    for (const s of selectedSections) for (const it of s.items) map[it.id] = n++;
    return map;
  }, [selectedSections]);

  const submit = async () => {
    if (!form.title.trim()) return toast.error(localMessage('请填写考试名称'));
    if (!form.course_id) return toast.error(localMessage('请选择课程'));
    if (selected.length === 0) return toast.error(localMessage('请至少选择 1 道题目'));
    if (classes.filter((c) => form.class_ids.includes(c.id)).length === 0) return toast.error(localMessage('请选择报考班级'));
    if (!form.start_at) return toast.error(localMessage('请设置开考时间'));
    if (!Number.isInteger(form.duration)||form.duration<1||form.time_mode==='window'&&!(Date.parse(form.end_at)>Date.parse(form.start_at)))
      return toast.error(localMessage('请核对作答时长和时间窗口'));
    if(selected.length>100)return toast.error(localMessage('试卷最多可选 100 道题'));
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/teacher/exams', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title, description: form.description, exam_type: form.exam_type,
          course_id: form.course_id, class_ids: form.class_ids,
          time_mode: form.time_mode, start_at:new Date(form.start_at).toISOString(),end_at:form.time_mode==='window'?new Date(form.end_at).toISOString():null,
          duration: Number(form.duration), auto_submit: form.auto_submit, allow_resubmit: form.allow_resubmit,
          publish_mode: form.publish_mode, publish_at: form.publish_at || null,
          question_ids:selectedSections.flatMap(s=>s.items.map(q=>q.id)), randomized: form.randomized,
          proctor_config: {
            require_face: form.require_face, face_strategy: 'once',
            allow_camera_skip: form.require_face && form.allow_camera_skip,
            max_fullscreen_exits:form.max_fullscreen_exits, capture_enabled:form.capture_enabled,
            fullscreen_locked: form.fullscreen_locked, max_switch: Number(form.max_switch),
            disable_copy: form.disable_copy, disable_paste: form.disable_paste,
            disable_devtools: form.disable_devtools, disable_zoom: form.disable_zoom,
            watermark: form.watermark,
          },
        }),
      });
      const j = await res.json();
      if (!res.ok) return toast.error(localMessage(j.error || '创建失败'));
      toast.success(localMessage('考试草稿已创建'));
      router.push('/teacher/exams/'+j.id);
    } catch { toast.error(localMessage('网络异常')); } finally {setSubmitting(false);}
  };

  return (
    <PageFrame>
      <SetActiveNav href="/teacher/exams" />
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-4 py-3">
        <BackButton to="/teacher/exams" />
        <div>
          <h1 className="text-lg font-semibold text-foreground"><UiLabel>布置考试</UiLabel></h1>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
      <Card className="border-border shadow-none">
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><Briefcase className="w-4 h-4 text-violet-500" /><UiLabel>考试信息</UiLabel></CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><label className="text-sm text-muted-foreground block mb-1.5"><UiLabel>考试名称</UiLabel></label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={uiText("例如：Python 程序设计 · 期中考试")} /></div>
          <div><label className="text-sm text-muted-foreground block mb-1.5"><UiLabel>课程</UiLabel></label>
            <Select value={String(form.course_id)} onValueChange={(v) => { const cls=courses.find(c=>c.id===Number(v))?.class_id;
                setForm({...form,course_id:Number(v),class_ids:cls?[cls]:[]});setKeyword('');setSelected([]);setTemplates([]);setCustomRoster(false);setBank([]); }}>
              <SelectTrigger className="w-full"><SelectValue placeholder={uiText("选择课程")} /></SelectTrigger>
              <SelectContent>{courses.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><label className="text-sm text-muted-foreground block mb-1.5"><UiLabel>考试类型</UiLabel></label>
            <Select value={form.exam_type} onValueChange={(v) => setForm({ ...form, exam_type: v })}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="quiz"><UiLabel>随堂测验</UiLabel></SelectItem>
                <SelectItem value="unit"><UiLabel>单元测验</UiLabel></SelectItem>
                <SelectItem value="midterm"><UiLabel>期中考试</UiLabel></SelectItem>
                <SelectItem value="final"><UiLabel>期末考试</UiLabel></SelectItem>
                <SelectItem value="makeup"><UiLabel>补考</UiLabel></SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-2"><label className="text-sm text-muted-foreground block mb-1.5"><UiLabel>考试说明（可选）</UiLabel></label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={uiText("对考生的考试要求、范围说明等")} rows={2} /></div>
          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-sm"><UiLabel>报考班级</UiLabel></legend>
            {customRoster&&<p className="mb-2 text-xs text-muted-foreground"><UiLabel>本课程按独立选课名单报考，发布时同步最新名单。</UiLabel></p>}
            <div className="flex flex-wrap gap-4">{classes.filter(c=>!customRoster||c.id===courses.find(row=>row.id===form.course_id)?.class_id).map(c=><label key={c.id} className="flex items-center gap-2 text-sm">
              <Checkbox disabled={customRoster} checked={form.class_ids.includes(c.id)} onCheckedChange={on=>setForm({...form,
                class_ids:on?[...form.class_ids,c.id]:form.class_ids.filter(v=>v!==c.id)})}/>{c.name}
            </label>)}</div>
          </fieldset>
        </CardContent>
      </Card>

      <Card className="border-border shadow-none">
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><UiLabel>时间与发布</UiLabel></CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-2">
              <Checkbox id="tm-fixed" checked={form.time_mode === 'fixed'} onCheckedChange={(v) => setForm({ ...form, time_mode: v ? 'fixed' : 'window' })} />
              <label htmlFor="tm-fixed" className="text-sm text-foreground"><UiLabel>定时开考 + 固定时长</UiLabel></label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="tm-window" checked={form.time_mode === 'window'} onCheckedChange={(v) => setForm({ ...form, time_mode: v ? 'window' : 'fixed' })} />
              <label htmlFor="tm-window" className="text-sm text-foreground"><UiLabel>开放窗口 + 个人计时</UiLabel></label>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="text-sm text-muted-foreground block mb-1.5"><UiLabel>{form.time_mode === 'fixed' ? '开考时间' : '窗口开始时间'}</UiLabel></label><Input type="datetime-local" aria-label={uiText("考试时间")} value={form.start_at} onChange={(e) => setForm({ ...form, start_at: e.target.value })} /></div>
            {form.time_mode === 'window' && <div><label className="text-sm text-muted-foreground block mb-1.5"><UiLabel>窗口结束时间</UiLabel></label><Input type="datetime-local" aria-label={uiText("截止时间")} value={form.end_at} onChange={(e) => setForm({ ...form, end_at: e.target.value })} /></div>}
            <div><label className="text-sm text-muted-foreground block mb-1.5"><UiLabel>作答时长（分钟）</UiLabel></label><Input type="number" min={1} value={form.duration} onChange={(e) => setForm({ ...form, duration: Number(e.target.value) })} /></div>
          </div>
          <p className="text-sm leading-6 text-muted-foreground">
            <UiLabel>{form.time_mode==='fixed'?'全班按统一开考时间倒计时，迟到会缩短作答时间。':'从学生进入时开始计时，最晚在窗口结束时交卷。'}</UiLabel>
            <UiLabel>到时自动交卷，成绩由教师复核后手动公布。</UiLabel>
          </p>
        </CardContent>
      </Card>
      </div>
      <Card className="border-border shadow-none">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2"><UiLabel>考试题目</UiLabel> <Badge className="bg-accent text-primary">{selected.length} <UiLabel>题 · 满分</UiLabel> {totalScore} <UiLabel>分</UiLabel></Badge></CardTitle>
          <div className="flex flex-wrap gap-2 max-sm:[&_button]:min-h-11">
            {!bankError&&!bankLoading&&<PaperBuilder key={form.course_id} bank={bank} templates={templates} selected={selected}
              onApply={questions=>{setSelected(questions);setKeyword('');toast.success(localMessage('已组卷，共 '+questions.length+' 题'));}}/>}
            <Button variant="outline" onClick={loadBank} disabled={!form.course_id||bankLoading}><RefreshCw/><UiLabel>刷新题库</UiLabel></Button>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-3">
            <SearchField className="w-full" placeholder={uiText("搜索题干、题型或知识点")} value={keyword} onChange={e=>setKeyword(e.target.value)}/>
            <div className="max-h-80 overflow-y-auto border rounded-xl divide-y">
              {bankLoading ? <div className="p-6 text-center text-muted-foreground"><UiLabel>加载题库中…</UiLabel></div> :
               bankError?<p role="alert" className="p-4 text-sm text-destructive"><UiLabel>题库读取失败，请刷新题库</UiLabel></p>:
               !matches.length&&keyword?<p className="p-4 text-sm"><UiLabel>暂无匹配题目</UiLabel></p>:
               bank.length === 0 ? <div className="p-6 text-center text-muted-foreground"><UiLabel>该课程暂无可用题目（需先在题库管理添加题目）</UiLabel></div> :
               matches.slice().sort(sortBankByTypeThenDifficulty).map((q) => (
                <div key={q.id} className="flex items-center gap-3 p-3 hover:bg-slate-50">
                  <Checkbox aria-label={uiText(questionTypeLabel(q.question_type)+q.id)} id={`bank-${q.id}`} checked={selected.some((x) => x.id === q.id)} onCheckedChange={() => toggleSelect(q)} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm line-clamp-1">{q.content}</p>
                    {optionPreview(q) && <p className="text-xs text-muted-foreground truncate mt-0.5" title={optionPreview(q)}><UiLabel>选项：</UiLabel>{optionPreview(q)}</p>}
                    <div className="flex gap-2 mt-0.5"><Badge className="text-xs bg-teal-50 text-teal-600"><UiLabel>{questionTypeLabel(q.question_type)}</UiLabel></Badge><Badge className="text-xs bg-amber-50 text-amber-600"><UiLabel>{difficultyLabel(q.difficulty)}</UiLabel></Badge>{q.knowledge_point_name && <span className="text-xs text-muted-foreground">{q.knowledge_point_name}</span>}</div>
                  </div>
                  {!selected.some((x) => x.id === q.id) && <Button variant="ghost" size="icon" title={uiText("加入")} onClick={() => addBank(q)}><Plus className="w-4 h-4 text-teal-600" /></Button>}
                </div>
              ))}
            </div>
          </div>
          <div className="max-h-96 min-w-0 overflow-auto">
            <p className="mb-3 text-sm font-medium"><UiLabel>试卷预览 · 已选</UiLabel> {selected.length} <UiLabel>题</UiLabel></p>
            {selected.length === 0 ? <div className="text-center text-muted-foreground border border-dashed rounded-xl py-8"><UiLabel>尚未选题</UiLabel></div> : (
              <div className="space-y-4">
                {selectedSections.map((sec) => (
                  <div key={sec.key}>
                    <div className="flex items-center gap-2 mb-2">
                      <div className={`w-1 h-4 rounded-full ${sec.key === 'objective' ? 'bg-indigo-500' : 'bg-teal-500'}`} />
                      <span className="text-xs font-semibold text-slate-600"><UiLabel>{sec.title}</UiLabel></span>
                      <span className="text-xs text-muted-foreground">{sec.items.length}<UiLabel>题</UiLabel></span>
                    </div>
                    <div className="space-y-2">
                      {sec.items.map((q) => (
                        <div key={q.id} className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl">
                          <span className={`w-6 h-6 rounded-md text-white text-xs font-bold flex items-center justify-center shrink-0 ${sec.key === 'objective' ? 'bg-primary' : 'bg-primary'}`}>{selectedNum[q.id]}</span>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm line-clamp-1">{q.content}</p>
                            {optionPreview(q) && <p className="text-xs text-muted-foreground truncate mt-0.5" title={optionPreview(q)}><UiLabel>选项：</UiLabel>{optionPreview(q)}</p>}
                            <div className="flex gap-2 mt-0.5"><Badge className="text-xs bg-teal-50 text-teal-600"><UiLabel>{questionTypeLabel(q.question_type)}</UiLabel></Badge><Badge className="text-xs bg-amber-50 text-amber-600"><UiLabel>{difficultyLabel(q.difficulty)}</UiLabel></Badge></div>
                          </div>
                          <span className="text-sm tabular-nums">{scores[q.id]} <UiLabel>分</UiLabel></span><Button aria-label={uiText("移除题目")} variant="ghost" size="icon" onClick={() => removeQ(q.id)}><X className="w-4 h-4 text-red-400" /></Button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="border-border shadow-none">
        <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
          <CardTitle className="text-base flex items-center gap-2"><UiLabel>防作弊与开考策略</UiLabel></CardTitle>
          <Switch id="rand" checked={form.randomized} onCheckedChange={(v) => setForm({ ...form, randomized: v })} />
          <label htmlFor="rand" className="text-sm text-slate-600"><UiLabel>题目 & 选项乱序</UiLabel></label>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="flex items-center gap-3"><Switch id="cf" checked={form.require_face} onCheckedChange={(v) => setForm({ ...form, require_face: v })} /><label htmlFor="cf" className="text-sm text-slate-600"><UiLabel>单人人脸检测（不核实身份，需浏览器支持）</UiLabel></label></div>
          {form.require_face && <div className="space-y-2 rounded-lg bg-muted/50 p-3">
            <div className="flex items-center gap-3">
              <Switch id="allow-camera-skip" checked={form.allow_camera_skip} onCheckedChange={v=>setForm({...form,allow_camera_skip:v})}/>
              <label htmlFor="allow-camera-skip" className="text-sm font-medium"><UiLabel>允许跳过摄像头</UiLabel></label>
            </div>
            <p className="text-xs leading-5 text-muted-foreground"><UiLabel>仅开考前检测一次。允许跳过时，监考页会标记跳过的学生。</UiLabel></p>
          </div>}
          <div className="flex items-center gap-3"><Switch id="fs" checked={form.fullscreen_locked} onCheckedChange={(v) => setForm({ ...form, fullscreen_locked: v })} /><label htmlFor="fs" className="text-sm text-slate-600"><UiLabel>全屏作答，退出时锁定试卷</UiLabel></label></div>
          {form.fullscreen_locked && <div className="space-y-2 rounded-lg bg-muted/50 p-3">
            <label htmlFor="exit-limit" className="text-sm font-medium"><UiLabel>退出全屏处理</UiLabel></label>
            <Select value={String(form.max_fullscreen_exits)} onValueChange={v=>setForm({...form,max_fullscreen_exits:v==='null'?null:Number(v)})}>
              <SelectTrigger id="exit-limit" className="w-full"><SelectValue/></SelectTrigger>
              <SelectContent>
                <SelectItem value="null"><UiLabel>仅锁定，恢复全屏后继续</UiLabel></SelectItem>
                <SelectItem value="0"><UiLabel>首次退出即交卷</UiLabel></SelectItem>
                {[1,2,3,4,5,10].map(n=><SelectItem key={n} value={String(n)}><UiLabel>允许锁定</UiLabel> {n} <UiLabel>次，第</UiLabel> {n+1} <UiLabel>次退出自动交卷</UiLabel></SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground"><UiLabel>锁定期间继续计时，刷新后保留次数。</UiLabel></p>
          </div>}
          <div className="flex items-center gap-3">
            <Switch id="captures" checked={form.capture_enabled} onCheckedChange={v=>setForm({...form,capture_enabled:v})}/>
            <label htmlFor="captures" className="text-sm"><UiLabel>请求共享考试标签页</UiLabel></label>
          </div>
          {form.capture_enabled && <p className="text-xs text-muted-foreground"><UiLabel>学生授权后每分钟采集一张考试页面，仅本场教师可查看，保留 24 小时。</UiLabel></p>}
          <div><label htmlFor="switch-limit" className="text-sm text-muted-foreground block mb-1.5"><UiLabel>切换标签页上限（单独计数，超过后交卷）</UiLabel></label><Input id="switch-limit" type="number" min={0} value={form.max_switch} onChange={(e) => setForm({ ...form, max_switch: Number(e.target.value) })} /></div>
          <div className="flex items-center gap-3"><Switch id="dc" checked={form.disable_copy} onCheckedChange={(v) => setForm({ ...form, disable_copy: v })} /><label htmlFor="dc" className="text-sm text-slate-600"><UiLabel>禁止复制</UiLabel></label></div>
          <div className="flex items-center gap-3"><Switch id="dp" checked={form.disable_paste} onCheckedChange={(v) => setForm({ ...form, disable_paste: v })} /><label htmlFor="dp" className="text-sm text-slate-600"><UiLabel>禁止粘贴</UiLabel></label></div>
          <div className="flex items-center gap-3"><Switch id="dd" checked={form.disable_devtools} onCheckedChange={(v) => setForm({ ...form, disable_devtools: v })} /><label htmlFor="dd" className="text-sm text-slate-600"><UiLabel>禁止开发者工具</UiLabel></label></div>
          <div className="flex items-center gap-3"><Switch id="dz" checked={form.disable_zoom} onCheckedChange={(v) => setForm({ ...form, disable_zoom: v })} /><label htmlFor="dz" className="text-sm text-slate-600"><UiLabel>禁止缩放手势</UiLabel></label></div>
          <div className="flex items-center gap-3"><Switch id="wm" checked={form.watermark} onCheckedChange={(v) => setForm({ ...form, watermark: v })} /><label htmlFor="wm" className="text-sm text-slate-600"><UiLabel>答题区个人水印</UiLabel></label></div>
        </CardContent>
      </Card>
      <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 rounded-xl border bg-card p-3">
        <span className="mr-auto text-sm text-muted-foreground">{form.class_ids.length} <UiLabel>个班级 ·</UiLabel> {selected.length} <UiLabel>题 ·</UiLabel> {totalScore} <UiLabel>分</UiLabel></span>
        <Button variant="outline" onClick={() => router.push('/teacher/exams')}><UiLabel>取消</UiLabel></Button>
        <Button className="bg-primary  px-6" onClick={submit} disabled={submitting||bankLoading||bankError}><UiLabel>{submitting ? '创建中…' : '创建考试草稿'}</UiLabel></Button>
      </div>
    </PageFrame>
  );
}
