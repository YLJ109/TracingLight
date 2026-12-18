import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Sparkles, Loader2, Wand2, RefreshCw, Plus, Zap } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { toast } from 'sonner';

import { apiFetch } from '@/lib/api-fetch';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { loadQuestionBank, type QuestionItem, type CourseItem, type KnowledgePoint } from '@/features/assignments/question-bank';

import { QUESTION_TYPE_LABELS as typeLabels, DIFFICULTY_LABELS as difficultyLabels } from '@/lib/labels';
const difficultyConfig: Record<string, string> = {
  easy: 'bg-green-100 text-green-700',
  medium: 'bg-amber-100 text-amber-700',
  hard: 'bg-red-100 text-red-700',
};


interface QuestionToolsProps {
  courses: CourseItem[];
  allKnowledgePoints: KnowledgePoint[];
  selectedQuestions: QuestionItem[];
  setSelectedQuestions: Dispatch<SetStateAction<QuestionItem[]>>;
  setQuestions: (questions:QuestionItem[])=>void;
  toggleQuestion: (question:QuestionItem)=>void;
  initial: {course:string; point:string; auto:boolean};
  count: number;
}

export function QuestionTools({courses,allKnowledgePoints,selectedQuestions,setSelectedQuestions,
  setQuestions,toggleQuestion,initial,count}:QuestionToolsProps) {
  const uiText=useUiText();
  const active=useRef<AbortController | null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  const [panel,setPanel]=useState<'random'|'ai'|null>(initial.auto?'ai':null);
  const showAIPanel=panel==='ai';
  const showRandom=panel==='random';
  const [aiCourseId, setAiCourseId] = useState(initial.course);
  const [aiKpId, setAiKpId] = useState(initial.point);
  const [aiType, setAiType] = useState('single_choice');
  const [aiDifficulty, setAiDifficulty] = useState('medium');
  const [aiCount, setAiCount] = useState(3);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiGenerated, setAiGenerated] = useState<QuestionItem[]>([]);

  // 随机组卷 state
  const [randCourseId, setRandCourseId] = useState(initial.course);
  const [randDifficulty, setRandDifficulty] = useState('all');
  const [randCount, setRandCount] = useState(5);
  const [randomizing, setRandomizing] = useState(false);

  const knowledgePoints=allKnowledgePoints.filter(kp=>String(kp.course_id)===aiCourseId);
  // AI 出题
  const handleAIGenerate = async () => {
    if (!aiKpId) { toast.error(localMessage('请选择知识点')); return; }
    if (active.current) return;
    const request=new AbortController();
    active.current=request;
    setAiGenerating(true);
    setAiGenerated([]);
    try {
      const res = await apiFetch('/api/ai/generate-questions', {
        method: 'POST', signal:request.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course_id: parseInt(aiCourseId) || undefined,
          knowledge_point_id: parseInt(aiKpId),
          question_type: aiType,
          difficulty: aiDifficulty,
          count: aiCount,
        }),
      });
      const data = await res.json();
      if (request.signal.aborted) return;
      if (data.success) {
        const generated = Array.isArray(data.data?.inserted)
          ? data.data.inserted
          : Array.isArray(data.data) ? data.data : [data.data].filter(Boolean);
        setAiGenerated(generated);
        try {
          const bank = await loadQuestionBank(request.signal);
          if (request.signal.aborted) return;
          setQuestions(bank.questions);
        } catch {
          if (request.signal.aborted) return;
          toast.error(localMessage('题目已生成，题库刷新失败。仍可从生成结果中选题。'));
        }
      } else {
        toast.error(localMessage(data.error || 'AI 出题失败'));
      }
    } catch {
      if (!request.signal.aborted) toast.error(localMessage('网络错误，请重试'));
    } finally {
      active.current=null;
      setAiGenerating(false);
    }
  };

  // 随机组卷：按课程+难度+数量从题库随机抽取加入选中（服务端校验课程归属并跳过锁定题）
  const handleRandomPaper = async () => {
    if (!randCourseId) { toast.error(localMessage('请选择课程')); return; }
    if (active.current) return;
    const request=new AbortController();
    active.current=request;
    setRandomizing(true);
    try {
      const res = await apiFetch('/api/teacher/questions/random', {
        method: 'POST', signal:request.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course_id: parseInt(randCourseId),
          difficulty: randDifficulty === 'all' ? undefined : randDifficulty,
          count: randCount,
          excludeIds: selectedQuestions.map(q => q.id),
        }),
      });
      const data = await res.json();
      if (request.signal.aborted) return;
      if (data.success) {
        const picked: QuestionItem[] = Array.isArray(data.data) ? data.data : [];
        if (picked.length === 0) {
          toast.error(localMessage('没有更多符合条件的题目（可能已全部选中或题库为空）'));
        } else {
          setSelectedQuestions(prev => {
            const existing = new Set(prev.map(q => q.id));
            const added = picked.filter(q => !existing.has(q.id));
            return [...prev, ...added];
          });
          toast.success(localMessage(`已随机抽取 ${picked.length} 道题`));
        }
      } else {
        toast.error(localMessage(data.error || '随机组卷失败'));
      }
    } catch {
      if (!request.signal.aborted) toast.error(localMessage('网络错误，请重试'));
    } finally {
      active.current=null;
      setRandomizing(false);
    }
  };

  return <>
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="mr-auto flex items-center gap-2 font-semibold"><FeatureIcon name="bank" className="size-6"/><UiLabel>可选题库</UiLabel> <span className="text-sm font-normal text-muted-foreground"><UiLabel>共</UiLabel> {count} <UiLabel>题</UiLabel></span></h2>
      <Button variant="outline" disabled={aiGenerating||randomizing} aria-expanded={showRandom} onClick={()=>{setPanel(showRandom?null:'random');}}><RefreshCw/><UiLabel>随机组卷</UiLabel></Button>
      <Button variant="outline" disabled={aiGenerating||randomizing} aria-expanded={showAIPanel} onClick={()=>{setPanel(showAIPanel?null:'ai');}}><Wand2/><UiLabel>AI 出题</UiLabel></Button>
    </div>
    {showAIPanel && (
      <Card className="pt-0">
        <CardHeader className="rounded-t-xl border-b bg-primary/[0.035] pt-3">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-lg">
              <FeatureIcon name="ai" className="size-7"/>
              <UiLabel>AI 智能出题</UiLabel>
            </CardTitle>
            <Button variant="ghost" size="sm" disabled={aiGenerating} onClick={() => setPanel(null)}><UiLabel>收起</UiLabel></Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground"><UiLabel>课程</UiLabel></Label>
              <Select disabled={aiGenerating} value={aiCourseId} onValueChange={(v) => { setAiCourseId(v); setAiKpId(''); setAiGenerated([]); }}>
                <SelectTrigger className="h-9 w-full"><SelectValue placeholder={uiText("选择课程")} /></SelectTrigger>
                <SelectContent>
                  {courses.map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground"><UiLabel>知识点</UiLabel></Label>
              <Select value={aiKpId} onValueChange={setAiKpId} disabled={aiGenerating||!aiCourseId}>
                <SelectTrigger className="h-9 w-full"><SelectValue placeholder={uiText(aiCourseId ? '选择知识点' : '先选课程')} /></SelectTrigger>
                <SelectContent>
                  {knowledgePoints.map(kp => <SelectItem key={kp.id} value={String(kp.id)}>{kp.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground"><UiLabel>题型</UiLabel></Label>
              <Select disabled={aiGenerating} value={aiType} onValueChange={setAiType}>
                <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="single_choice"><UiLabel>单选题</UiLabel></SelectItem>
                  <SelectItem value="multiple_choice"><UiLabel>多选题</UiLabel></SelectItem>
                  <SelectItem value="judgment"><UiLabel>判断题</UiLabel></SelectItem>
                  <SelectItem value="fill_blank"><UiLabel>填空题</UiLabel></SelectItem>
                  <SelectItem value="short_answer"><UiLabel>简答题</UiLabel></SelectItem>
                  <SelectItem value="code"><UiLabel>编程题</UiLabel></SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground"><UiLabel>难度</UiLabel></Label>
              <Select disabled={aiGenerating} value={aiDifficulty} onValueChange={setAiDifficulty}>
                <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="easy"><UiLabel>简单</UiLabel></SelectItem>
                  <SelectItem value="medium"><UiLabel>中等</UiLabel></SelectItem>
                  <SelectItem value="hard"><UiLabel>困难</UiLabel></SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground"><UiLabel>生成数量</UiLabel></Label>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map(n => (
                  <button
                    key={n}
                    disabled={aiGenerating} onClick={() => setAiCount(n)}
                    className={`w-8 h-8 rounded-lg text-sm font-medium transition-all ${aiCount === n ? 'bg-primary text-white shadow-md' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <Button
              onClick={handleAIGenerate}
              disabled={aiGenerating || !aiKpId}
              className="gap-2"
            >
              {aiGenerating ? <><Loader2 className="w-4 h-4 animate-spin" /> <UiLabel>生成中...</UiLabel></> : <><Zap className="w-4 h-4" /> <UiLabel>生成题目</UiLabel></>}
            </Button>
          </div>

          {/* AI 生成结果 */}
          {aiGenerated.length > 0 && (
            <div className="space-y-3 pt-3 border-t border-slate-200">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span className="text-sm font-medium text-foreground"><UiLabel>AI 已生成</UiLabel> {aiGenerated.length} <UiLabel>道题目（已加入题库）</UiLabel></span>
                <Button variant="ghost" size="sm" className="gap-1 text-xs h-7" onClick={() => {
                  aiGenerated.forEach(q => {
                    if (!selectedQuestions.find(s => s.id === q.id)) {
                      setSelectedQuestions(prev => [...prev, q]);
                    }
                  });
                }}>
                  <Plus className="w-3 h-3" /> <UiLabel>全部选中</UiLabel>
                </Button>
              </div>
              {aiGenerated.map((q, idx) => (
                <div key={q.id} className="p-3 bg-card rounded-lg border border-border flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-primary/10 text-primary text-xs flex items-center justify-center font-bold shrink-0 mt-0.5">{idx + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <Badge variant="secondary" className="text-xs"><UiLabel>{typeLabels[q.question_type] || '其他题型'}</UiLabel></Badge>
                      <Badge className={`text-xs ${difficultyConfig[q.difficulty]}`} variant="secondary"><UiLabel>{difficultyLabels[q.difficulty]}</UiLabel></Badge>
                      <span className="text-xs text-slate-400">{q.default_score}<UiLabel>分</UiLabel></span>
                    </div>
                    <p className="text-sm text-foreground line-clamp-2">{q.content}</p>
                    <p className="text-xs text-green-600 mt-1 font-mono"><UiLabel>答案：</UiLabel>{q.answer}</p>
                    {q.options && (() => {
                      const rawOpts: unknown = typeof q.options === 'string' ? (() => { try { return JSON.parse(q.options as string); } catch { return []; } })() : q.options;
                      const opts: string[] = Array.isArray(rawOpts)
                        ? rawOpts.map((o, i) => {
                            if (typeof o === 'string') return o;
                            if (o && typeof o === 'object') {
                              const t = (o as { text?: string }).text ?? '';
                              const l = (o as { label?: string; key?: string }).label || (o as { key?: string }).key || String.fromCharCode(65 + i);
                              return t ? `${l}. ${t}` : l;
                            }
                            return String(o);
                          })
                        : rawOpts && typeof rawOpts === 'object'
                          ? Object.entries(rawOpts as Record<string, unknown>).map(([k, v]) => `${k}. ${String(v ?? '')}`)
                          : [];
                      if (opts.length === 0) return null;
                      return (
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {opts.map((opt, i) => (
                            <span key={i} className={`px-2 py-0.5 rounded text-xs font-medium ${
                              opt.trim() === q.answer?.trim() ? 'bg-green-100 text-green-700 border border-green-200' : 'bg-slate-50 text-muted-foreground border border-slate-150'
                            }`}>{opt}</span>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                  <Button
                    size="sm"
                    variant={selectedQuestions.find(s => s.id === q.id) ? 'default' : 'outline'}
                    className="shrink-0 h-8"
                    onClick={() => toggleQuestion(q)}
                  >
                    {selectedQuestions.find(s => s.id === q.id) ? '已选' : '选择'}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    )}

    {showRandom && <Card>
      <CardContent className="px-4">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
              <RefreshCw className="w-4 h-4 text-white" />
            </div>
            <span className="font-semibold text-foreground"><UiLabel>随机组卷</UiLabel></span>
          </div>
          <Select value={randCourseId} onValueChange={setRandCourseId}>
            <SelectTrigger className="w-[160px] h-9"><SelectValue placeholder={uiText("选择课程")} /></SelectTrigger>
            <SelectContent>
              {courses.map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={randDifficulty} onValueChange={setRandDifficulty}>
            <SelectTrigger className="w-[120px] h-9"><SelectValue placeholder={uiText("难度")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all"><UiLabel>全部难度</UiLabel></SelectItem>
              {Object.entries(difficultyLabels).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground"><UiLabel>抽</UiLabel></span>
            <Input
              type="number" min={1} max={100}
              value={randCount}
              onChange={e => setRandCount(Math.max(1, Math.min(100, parseInt(e.target.value) || 1)))}
              className="w-16 h-9 text-center"
            />
            <span className="text-xs text-muted-foreground"><UiLabel>题</UiLabel></span>
          </div>
          <Button
            onClick={handleRandomPaper}
            disabled={randomizing || !randCourseId}
            className="gap-1 h-9 "
          >
            {randomizing ? <><Loader2 className="w-4 h-4 animate-spin" /> <UiLabel>抽取中...</UiLabel></> : <><RefreshCw className="w-4 h-4" /> <UiLabel>随机抽取</UiLabel></>}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground mt-2"><UiLabel>按“课程 + 难度 + 数量”从题库随机抽取并加入右侧已选列表（自动跳过已锁定与已选题目，仅限本人课程）</UiLabel></p>
      </CardContent>
    </Card>}

  </>;
}
