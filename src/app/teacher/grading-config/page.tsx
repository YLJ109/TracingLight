'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { SetActiveNav } from '@/components/app-shell';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Toolbar, SearchField, ChoiceField } from '@/components/ui/workspace';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { QUESTION_TYPE_LABELS } from '@/lib/labels';
import type { GradingComparison } from '@/services/grading-comparison';
import { SlidersHorizontal, Plus, Pencil, Trash2, Copy, Loader2, Info, Power, ArrowLeft, Download } from 'lucide-react';

interface GradeLevel { min: number; label: string }
interface RuleItem {
  id: number;
  name: string;
  course_id: number | null;
  course_name: string;
  question_type: string | null;
  scoring_criteria: string | null;
  deduction_rules: string | null;
  comment_style: string | null;
  grade_levels: GradeLevel[] | null;
  is_active: boolean | null;
}
interface CourseItem { id: number; name: string }

const DEFAULT_LEVELS: GradeLevel[] = [
  { min: 90, label: '优秀' }, { min: 75, label: '良好' }, { min: 60, label: '及格' }, { min: 0, label: '不及格' },
];
const COMMENT_STYLES = ['严谨专业', '鼓励式', '简洁明了'];

interface FormState {
  id?: number;
  name: string;
  course_id: string; // '' = 全部课程
  question_type: string; // '' = 全部题型
  scoring_criteria: string;
  deduction_rules: string;
  comment_style: string;
  levels: GradeLevel[];
  is_active: boolean;
}

const EMPTY_FORM: FormState = {
  name: '', course_id: '', question_type: '', scoring_criteria: '', deduction_rules: '', comment_style: '严谨专业', levels: DEFAULT_LEVELS.map((l) => ({ ...l })), is_active: true,
};

export default function GradingConfigPage() {
  const uiText=useUiText();
  const router = useRouter();
  const [rules, setRules] = useState<RuleItem[]>([]);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [comparison,setComparison] = useState<GradingComparison | null>(null);
  const [exporting,setExporting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [failed,setFailed]=useState(false);
  const [query,setQuery]=useState('');
  const [scope,setScope]=useState('all');

  const load = useCallback(async () => {
    setFailed(false);
    setLoading(true);
    try {
      const [r1, r2] = await Promise.all([
        apiFetch('/api/teacher/grading-config').then((r) => r.json()),
        apiFetch('/api/teacher/courses').then((r) => r.json()),
      ]);
      if (!r1.success || !r2.success) throw new Error();
      setRules(r1.data || []);
      setComparison(r1.comparison ?? null);
      setCourses(r2.data?.courses ?? r2.data ?? []);
    } catch { setFailed(true); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const exportComparison = async () => {
    setExporting(true);
    try {
      const response = await apiFetch('/api/teacher/grading-config?format=csv');
      if (response.status === 204) {
        toast.info(localMessage('暂无数据'));
        await load();
        return;
      }
      if (!response.ok || !response.headers.get('Content-Type')?.includes('text/csv')) {
        toast.error(localMessage('导出失败，请核对登录状态后重试'));
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = 'grading-comparison.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      toast.error(localMessage('导出失败，请检查连接后重试'));
    } finally {
      setExporting(false);
    }
  };

  const openForm = (r?: RuleItem) => {
    if (r) {
      setForm({
        id: r.id, name: r.name,
        course_id: r.course_id ? String(r.course_id) : '',
        question_type: r.question_type || '',
        scoring_criteria: r.scoring_criteria || '',
        deduction_rules: r.deduction_rules || '',
        comment_style: r.comment_style || '严谨专业',
        levels: (r.grade_levels?.length ? r.grade_levels : DEFAULT_LEVELS).map((l) => ({ ...l })),
        is_active: r.is_active !== false,
      });
    } else {
      setForm({ ...EMPTY_FORM, levels: DEFAULT_LEVELS.map((l) => ({ ...l })) });
    }
    setFormOpen(true);
  };

  const [sample,setSample]=useState(85);
  const levels=[...form.levels].sort((a,b)=>b.min-a.min);
  const invalid=levels.some((level,i)=>!level.label.trim() || !Number.isFinite(level.min) ||
    level.min<0 || level.min>100 || (i>0 && level.min===levels[i-1].min)) || levels.at(-1)?.min!==0;
  const save = async () => {
    if (invalid || saving) return;
    if (!form.name.trim()) { toast.error(localMessage('请填写规则名称')); return; }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        course_id: form.course_id ? Number(form.course_id) : null,
        question_type: form.question_type || null,
        scoring_criteria: form.scoring_criteria,
        deduction_rules: form.deduction_rules,
        comment_style: form.comment_style,
        grade_levels: levels,
        is_active: form.is_active,
      };
      const res = await apiFetch(form.id ? `/api/teacher/grading-config/${form.id}` : '/api/teacher/grading-config', {
        method: form.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (d.success) {
        toast.success(localMessage(form.is_active?'批改规则已保存并启用':'批改规则已保存，当前未启用'));
        setFormOpen(false);
        load();
      } else {
        toast.error(localMessage(d.error || '保存失败'));
      }
    } catch { toast.error(localMessage('网络错误')); }
    finally { setSaving(false); }
  };

  const toggleActive = async (r: RuleItem) => {
    try {
      const res = await apiFetch(`/api/teacher/grading-config/${r.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !r.is_active }),
      });
      const d = await res.json();
      if (d.success) {
        toast.success(localMessage(d.data?.is_active ? '规则已启用，批改立即生效' : '规则已停用'));
        load();
      } else toast.error(localMessage(d.error || '操作失败'));
    } catch { toast.error(localMessage('网络错误')); }
  };

  const duplicate = (r: RuleItem) => {
    setForm({
      id: undefined, name: `${r.name}（副本）`,
      course_id: r.course_id ? String(r.course_id) : '',
      question_type: r.question_type || '',
      scoring_criteria: r.scoring_criteria || '',
      deduction_rules: r.deduction_rules || '',
      comment_style: r.comment_style || '严谨专业',
      levels: (r.grade_levels?.length ? r.grade_levels : DEFAULT_LEVELS).map((l) => ({ ...l })),
      is_active: false,
    });
    setFormOpen(true);
    toast.info(localMessage('已复制为新规则（默认停用，编辑后启用）'));
  };

  const remove = async (id: number) => {
    try {
      const res = await apiFetch(`/api/teacher/grading-config/${id}`, { method: 'DELETE' });
      const d = await res.json();
      if (d.success) { toast.success(localMessage('已删除')); setRules((prev) => prev.filter((r) => r.id !== id)); }
      else toast.error(localMessage(d.error || '删除失败'));
    } catch { toast.error(localMessage('网络错误')); }
  };

  const scopeBadge = (r: RuleItem) => {
    const parts: string[] = [];
    parts.push(r.course_id ? (r.course_name || `课程${r.course_id}`) : '全部课程');
    parts.push(r.question_type ? (QUESTION_TYPE_LABELS[r.question_type] || r.question_type) : '全部题型');
    return parts;
  };

  const visible=rules.filter(r=>(scope==='all'||(scope==='enabled')===!!r.is_active)
    && [r.name,...scopeBadge(r)].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="space-y-4">
      <SetActiveNav href="/teacher/grading-config"/>
      <Toolbar>
        <SearchField value={query} onChange={e=>setQuery(e.target.value)} placeholder={uiText("搜索规则、课程或题型")}/>
        <ChoiceField label={uiText("启用状态")} value={scope} onChange={setScope} options={[
          {value:'all',label:'全部状态'},{value:'enabled',label:'已启用'},{value:'disabled',label:'未启用'}
        ]}/>
        <Button variant="ghost" onClick={()=>{setScope('all');setQuery('');}}><UiLabel>重置</UiLabel></Button>
        <Button className="ml-auto" variant="outline" onClick={()=>router.push('/teacher/assignments')}><ArrowLeft/><UiLabel>作业管理</UiLabel></Button>
        <Button disabled={loading||failed} onClick={()=>openForm()}><Plus/><UiLabel>新建规则</UiLabel></Button>
      </Toolbar>
      {!loading && !failed && comparison && <section className="rounded-xl border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold"><UiLabel>主观题复核对比</UiLabel></h2>
          {comparison.samples > 0 && <Button size="sm" variant="outline" onClick={exportComparison} disabled={exporting}>
            {exporting ? <Loader2 className="animate-spin"/> : <Download/>}
            <UiLabel>{exporting ? '导出中…' : '导出匿名明细'}</UiLabel>
          </Button>}
        </div>
        {comparison.samples ? <>
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ['已复核题次',comparison.samples],['分数一致',comparison.same],['建议分偏高',comparison.higher],
              ['建议分偏低',comparison.lower],['平均绝对分差（百分制）',comparison.meanAbsoluteGap?.toFixed(1)],
            ].map(([label,value])=><div key={label}>
              <dt className="text-xs text-muted-foreground"><UiLabel>{label}</UiLabel></dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
            </div>)}
          </dl>
          <p className="mt-2 text-xs leading-5 text-muted-foreground"><UiLabel>仅统计本人已复核的作业简答题、编程题和论述题。每题以最新复核分与原建议分比较。</UiLabel></p>
        </> : <p className="mt-1 text-sm text-muted-foreground"><UiLabel>在作业批改中确认主观题评分后，这里会显示建议分与复核分的差异。</UiLabel></p>}
      </section>}
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Info className="size-4 shrink-0"/><UiLabel>优先使用同时匹配课程和题型的已启用规则。修改将在下次 AI 批改时生效。</UiLabel>
      </p>
      {failed ? <p role="alert"><UiLabel>规则加载失败</UiLabel> <Button onClick={load}><UiLabel>重试</UiLabel></Button></p> : loading ? (
        <div className="flex items-center justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : rules.length === 0 ? (
        <div className="empty-state">
          <SlidersHorizontal className="w-12 h-12" />
          <p className="text-sm mt-3"><UiLabel>还没有批改规则</UiLabel></p>
          <p className="text-xs mt-1 opacity-70"><UiLabel>AI 将按默认标准批改。创建规则后可自定义评分标准与评语风格</UiLabel></p>
        </div>
      ) : (
        <div className="space-y-3">
          {!visible.length && <p className="py-10 text-center text-muted-foreground"><UiLabel>没有匹配的规则</UiLabel></p>}
          {visible.map(r=>(
            <Card key={r.id} className="py-0">
              <CardContent className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-800">{r.name}</span>
                      {scopeBadge(r).map((p) => <Badge key={p} variant="secondary" className="text-xs">{p}</Badge>)}
                      <Badge className={`text-xs border-0 ${r.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        <Power className="w-3 h-3 mr-0.5" /><UiLabel>{r.is_active ? '启用中' : '已停用'}</UiLabel>
                      </Badge>
                    </div>
                    <div className="text-xs text-slate-500 mt-1.5 space-y-0.5">
                      {r.scoring_criteria && <p className="truncate"><UiLabel>评分标准：</UiLabel>{r.scoring_criteria}</p>}
                      {r.deduction_rules && <p className="truncate"><UiLabel>扣分规则：</UiLabel>{r.deduction_rules}</p>}
                      {r.comment_style && <p><UiLabel>评语风格：</UiLabel>{r.comment_style}</p>}
                      {r.grade_levels && r.grade_levels.length > 0 && (
                        <p><UiLabel>等级：</UiLabel>{r.grade_levels.map((g) => `${g.label}≥${g.min}`).join(' / ')}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => toggleActive(r)} title={uiText(r.is_active ? '停用' : '启用')}>
                      <Power className={`w-3.5 h-3.5 ${r.is_active ? 'text-emerald-600' : 'text-muted-foreground'}`} />
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0" onClick={() => openForm(r)} title={uiText("编辑")}><Pencil className="w-3.5 h-3.5 text-slate-500" /></Button>
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0" onClick={() => duplicate(r)} title={uiText("复制复用")}><Copy className="w-3.5 h-3.5 text-slate-500" /></Button>
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0" onClick={() => remove(r.id)} title={uiText("删除")}><Trash2 className="w-3.5 h-3.5 text-red-400" /></Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* 表单弹层 */}
      <Dialog open={formOpen} onOpenChange={open=>{if(!saving)setFormOpen(open);}}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl">
          <DialogTitle><UiLabel>{form.id?'编辑批改规则':'新建批改规则'}</UiLabel></DialogTitle>

            <div>
              <label className="text-xs font-medium text-slate-500 mb-1 block"><UiLabel>规则名称</UiLabel> <span className="text-red-500">*</span></label>
              <Input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder={uiText("如：Python 课程简答题严格标准")} className="text-sm" />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-500 mb-1 block"><UiLabel>适用课程</UiLabel></label>
                <Select value={form.course_id || 'all'} onValueChange={(v) => setForm((p) => ({ ...p, course_id: v === 'all' ? '' : v }))}>
                  <SelectTrigger className="text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all"><UiLabel>全部课程</UiLabel></SelectItem>
                    {courses.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500 mb-1 block"><UiLabel>适用题型</UiLabel></label>
                <Select value={form.question_type || 'all'} onValueChange={(v) => setForm((p) => ({ ...p, question_type: v === 'all' ? '' : v }))}>
                  <SelectTrigger className="text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all"><UiLabel>全部题型</UiLabel></SelectItem>
                    {Object.entries(QUESTION_TYPE_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-500 mb-1 block"><UiLabel>评分标准（告诉 AI 按什么维度和权重给分）</UiLabel></label>
              <textarea
                value={form.scoring_criteria}
                onChange={(e) => setForm((p) => ({ ...p, scoring_criteria: e.target.value }))}
                placeholder={uiText('默认：按知识准确性/逻辑完整性/表达清晰度/拓展性四个维度评分。\n可自定义，如：代码题重点考查功能正确性(70%)与代码规范(30%)，功能正确即不低于 60%。')}
                rows={4}
                className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-violet-200"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-500 mb-1 block"><UiLabel>扣分规则</UiLabel></label>
              <textarea
                value={form.deduction_rules}
                onChange={(e) => setForm((p) => ({ ...p, deduction_rules: e.target.value }))}
                placeholder={uiText('如：每出现一处概念性错误扣 2 分；未答完整按完成度扣分；错别字不扣分；抄袭雷同直接 0 分。')}
                rows={3}
                className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-violet-200"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-500 mb-1 block"><UiLabel>评语风格</UiLabel></label>
              <div className="flex gap-2">
                {COMMENT_STYLES.map((st) => (
                  <button
                    key={st}
                    onClick={() => setForm((p) => ({ ...p, comment_style: st }))}
                    className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${form.comment_style === st ? 'bg-primary text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                  >{st}</button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-500 mb-1 block"><UiLabel>成绩等级划分（按得分百分比，下限需从高到低且最低为 0）</UiLabel></label>
              <div className="space-y-1.5">
                {form.levels.map((lv, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input
                      aria-label={uiText(lv.label+"等级下限")} type="number" min={0} max={100} value={lv.min}
                      onChange={(e) => {
                        const min = Number(e.target.value);
                        setForm((p) => ({ ...p, levels: p.levels.map((l, j) => (j === i ? { ...l, min } : l)) }));
                      }}
                      className="w-20 text-sm"
                    />
                    <span className="text-xs text-muted-foreground"><UiLabel>% 及以上</UiLabel></span>
                    <Input
                      maxLength={10} value={lv.label}
                      onChange={(e) => setForm((p) => ({ ...p, levels: p.levels.map((l, j) => (j === i ? { ...l, label: e.target.value } : l)) }))}
                      className="flex-1 text-sm"
                      placeholder={uiText("等级名称")}
                    />
                    {form.levels.length > 1 && (
                      <button onClick={() => setForm((p) => ({ ...p, levels: p.levels.filter((_, j) => j !== i) }))} className="text-muted-foreground hover:text-red-500 text-lg leading-none px-1">×</button>
                    )}
                  </div>
                ))}
              </div>
              <button
                onClick={() => setForm((p) => ({ ...p, levels: [...p.levels, { min: 0, label: '' }] }))}
                className="text-xs text-primary hover:text-primary mt-1.5"
              ><UiLabel>+ 添加等级</UiLabel></button>
            </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-3 text-sm">
            <label htmlFor="sample-score"><UiLabel>规则自检 · 得分率</UiLabel></label>
            <Input id="sample-score" type="number" min={0} max={100} value={sample} className="w-20" onChange={e=>setSample(Number(e.target.value))}/>
            <span>%</span>
            <output aria-live="polite" className="font-medium text-primary">{invalid?'请填写等级名称，分数下限须在 0–100 之间且不重复，最低档为 0。':
              sample<0 || sample>100?'请输入 0–100 的得分率':'对应等级 · '+levels.find(level=>sample>=level.min)?.label}</output>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))} className="accent-primary" />
                <UiLabel>立即启用（启用后 AI 批改按此规则执行）</UiLabel>
              </label>
              <div className="flex gap-2">
                <Button variant="outline" disabled={saving} onClick={() => setFormOpen(false)}><UiLabel>取消</UiLabel></Button>
                <Button disabled={saving || invalid} onClick={save}>
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : '保存规则'}
                </Button>
              </div>
            </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
