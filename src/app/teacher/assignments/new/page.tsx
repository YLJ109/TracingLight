'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { QuestionTools } from '@/features/assignments/question-tools';
import { QuestionSelection } from '@/features/assignments/question-selection';
import { allocateScores } from '@/lib/score-allocator';
import { PageFrame, Pager, SearchField } from '@/components/ui/workspace';
import { toast } from 'sonner';

import { apiFetch } from '@/lib/api-fetch';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BookOpen, Clock, Loader2, Users, ShieldCheck } from 'lucide-react';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { BackButton } from '@/components/ui/back-button';

import { loadQuestionBank, type QuestionItem, type CourseItem, type KnowledgePoint } from '@/features/assignments/question-bank';

import { QUESTION_TYPE_LABELS as typeLabels, DIFFICULTY_LABELS as difficultyLabels } from '@/lib/labels';

// 选题列表排序：先按题型分组次序，再按难度（简单→中等→困难）
const QUESTION_TYPE_ORDER: Record<string, number> = {
  single_choice: 0, multi_choice: 1, choice_single: 0, choice_multiple: 1,
  judgment: 2, fill_blank: 3, short_answer: 4, essay: 5,
  programming: 6, code: 6, attachment: 7,
};
const QUESTION_DIFFICULTY_WEIGHT: Record<string, number> = { easy: 0, medium: 1, hard: 2 };
const sortByTypeThenDifficulty = (a: QuestionItem, b: QuestionItem) =>
  (QUESTION_TYPE_ORDER[a.question_type] ?? 99) - (QUESTION_TYPE_ORDER[b.question_type] ?? 99) ||
  (QUESTION_DIFFICULTY_WEIGHT[a.difficulty] ?? 1) - (QUESTION_DIFFICULTY_WEIGHT[b.difficulty] ?? 1) ||
  a.id - b.id;

export default function NewAssignmentPage() {
  const uiText=useUiText();
  const router = useRouter();
  // P2-1：学情看板「针对薄弱点 AI 布置作业」入口预填
  const searchParamsNew = useSearchParams();
  const [step, setStep] = useState(1);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [courseId, setCourseId] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [selectedQuestions, setSelectedQuestions] = useState<QuestionItem[]>([]);
  const [reviewMode, setReviewMode] = useState('auto_judge'); // auto_judge / teacher_review / auto
  const [peerReviewEnabled, setPeerReviewEnabled] = useState(false);
  const [peerReviewCount, setPeerReviewCount] = useState(2);
  // 防作弊监督配置（老师可选，学生作答时据此强制行为 + 系统记录）
  const [monitorDisabled, setMonitorDisabled] = useState(false); // 总开关：收起整块配置
  const [disableCopy, setDisableCopy] = useState(false);
  const [disablePaste, setDisablePaste] = useState(false);
  const [enableFullscreen, setEnableFullscreen] = useState(false);
  const [disableDevtools, setDisableDevtools] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCourse, setFilterCourse] = useState('all');
  const [filterType, setFilterType] = useState('all');
  const [filterDifficulty, setFilterDifficulty] = useState('all');
  const [submitting, setSubmitting] = useState(false);


  const [initial,setInitial]=useState({course:'',point:'',auto:false});
  // 存储全部知识点缓存
  const [allKnowledgePoints, setAllKnowledgePoints] = useState<KnowledgePoint[]>([]);

  const [bankError,setBankError] = useState(false);
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    const request = new AbortController();
    setLoading(true);
    setBankError(false);
    loadQuestionBank(request.signal)
      .then(bank=>{
        if (request.signal.aborted) return;
        setQuestions(bank.questions);
        setCourses(bank.courses);
        setAllKnowledgePoints(bank.knowledgePoints);
        const auto = searchParamsNew.get('auto_ai')==='1';
        const point = auto ? bank.knowledgePoints.find(k=>String(k.id)===searchParamsNew.get('ai_kp_id')) : null;
        const course = searchParamsNew.get('course_id') || String(point?.course_id ?? '');
        if (bank.courses.some(c=>String(c.id)===course)) {
          setCourseId(course);
          setFilterCourse(course);
      }
      setInitial({
        course:bank.courses.some(c=>String(c.id)===course)?course:'',
        point:point && String(point.course_id)===course ? String(point.id) : '',
        auto,
      });
      })
      .catch(()=>{if(!request.signal.aborted) setBankError(true);})
      .finally(()=>{if(!request.signal.aborted) setLoading(false);});
    return ()=>request.abort();
  },[searchParamsNew,retry]);

  const filteredQuestions = questions
    .filter(q => {
      const type = q.question_type==='multi_choice'?'multiple_choice':q.question_type==='programming'?'code':q.question_type;
      if (filterType !== 'all' && type !== filterType) return false;
      if (filterDifficulty !== 'all' && q.difficulty !== filterDifficulty) return false;
      if (filterCourse && filterCourse !== 'all' && q.course_id !== parseInt(filterCourse)) return false;
      if (searchTerm && !q.content.toLowerCase().includes(searchTerm.toLowerCase())) return false;
      return true;
    })
    .sort(sortByTypeThenDifficulty);

  // 选题分页：每页 10 题（筛选变化时回到第 1 页）
  const PAGE_SIZE = 10;
  const [questionPage, setQuestionPage] = useState(1);
  const questionTotalPages = Math.max(1, Math.ceil(filteredQuestions.length / PAGE_SIZE));
  const safePage = Math.min(questionPage, questionTotalPages);
  const pagedQuestions = filteredQuestions.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  useEffect(() => { setQuestionPage(1); }, [filterType, filterDifficulty, filterCourse, searchTerm]);

  const toggleQuestion = (q: QuestionItem) => {
    setSelectedQuestions(prev =>
      prev.find(p => p.id === q.id)
        ? prev.filter(p => p.id !== q.id)
        : [...prev, q]
    );
  };

  const {scores,total:totalScore} = allocateScores(selectedQuestions);

  const handleSubmit = async () => {
    if (!title) { toast.error(localMessage('请输入作业标题')); return; }
    if (!courseId) { toast.error(localMessage('请选择课程')); return; }
    if (!startTime) { toast.error(localMessage('请选择开始时间')); return; }
    if (!endTime) { toast.error(localMessage('请选择截止时间')); return; }
    if (selectedQuestions.length === 0) { toast.error(localMessage('请至少选择一道题目')); return; }
    if (endTime <= startTime) { toast.error(localMessage('截止时间须晚于开始时间')); return; }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/teacher/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title, description,
          course_id: parseInt(courseId),
          question_ids: selectedQuestions.map(q => q.id),
          total_score: totalScore,
          question_scores: scores,
          start_time: startTime, end_time: endTime,
          review_mode: reviewMode,
          peer_review: peerReviewEnabled ? { enabled: true, count: peerReviewCount, reveal_name: false } : undefined,
          monitor_config: monitorDisabled
            ? undefined
            : {
                disable_copy: disableCopy,
                disable_paste: disablePaste,
                enable_fullscreen: enableFullscreen,
                disable_devtools: disableDevtools,
              },
        }),
      });
      const data = await res.json();
      if (data.success) {
        router.push('/teacher/assignments');
      } else {
        toast.error(localMessage(data.error || '创建作业失败'));
      }
    } catch {
      toast.error(localMessage('网络错误，请重试'));
    } finally {
      setSubmitting(false);
    }
  };

  if (bankError) return <Card className="items-center py-10"><p role="alert"><UiLabel>题库加载失败</UiLabel></p><Button onClick={()=>setRetry(v=>v+1)}><UiLabel>重试</UiLabel></Button></Card>;
  if (loading) return <div role="status"  className="py-12 text-center"><UiLabel>正在加载题库…</UiLabel></div>;
  return (
    <PageFrame>
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <BackButton /><h1 className="text-xl font-semibold"><UiLabel>新建作业</UiLabel></h1>
        <ol aria-label={uiText("作业发布步骤")} className="ml-auto flex items-center justify-between gap-1 rounded-xl border bg-card p-1 max-sm:w-full">
          {['选题','设置','预览发布'].map((label,i)=>
            <li key={label} aria-current={step===i+1?'step':undefined}
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-muted-foreground aria-[current=step]:bg-primary/10 aria-[current=step]:font-medium aria-[current=step]:text-primary sm:gap-2 sm:px-4">
              <span className={'grid size-5 place-items-center rounded-full text-xs '+(step>i?'bg-primary text-primary-foreground':'bg-muted')}>{i+1}</span>
              <UiLabel>{label}</UiLabel>
            </li>)}
        </ol>
      </div>


      <div className="space-y-4" hidden={step!==1}>
        <QuestionTools courses={courses} allKnowledgePoints={allKnowledgePoints}
          selectedQuestions={selectedQuestions} setSelectedQuestions={setSelectedQuestions}
          setQuestions={setQuestions} toggleQuestion={toggleQuestion}
          initial={initial} count={filteredQuestions.length}/>
        {step===1 && <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <Card className="min-w-0 gap-0 py-0">
              <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 max-sm:grid max-sm:grid-cols-2 max-sm:[&_button]:h-11 max-sm:[&_button]:w-full max-sm:[&_button]:min-w-0">
                <SearchField placeholder={uiText("搜索题干")} value={searchTerm} onChange={e=>setSearchTerm(e.target.value)} className="min-w-40 flex-1 max-sm:col-span-2 max-sm:w-full max-sm:[&_input]:h-11"/>
                <Select value={filterCourse} onValueChange={setFilterCourse}>
                  <SelectTrigger aria-label={uiText("题库课程")} className="w-[160px] max-sm:col-span-2"><SelectValue placeholder={uiText("全部课程")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all"><UiLabel>全部课程</UiLabel></SelectItem>
                    {courses.map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={filterType} onValueChange={setFilterType}>
                  <SelectTrigger className="w-[120px]"><SelectValue placeholder={uiText("题型")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all"><UiLabel>全部题型</UiLabel></SelectItem>
                    <SelectItem value="single_choice"><UiLabel>单选题</UiLabel></SelectItem>
                    <SelectItem value="multiple_choice"><UiLabel>多选题</UiLabel></SelectItem>
                    <SelectItem value="judgment"><UiLabel>判断题</UiLabel></SelectItem>
                    <SelectItem value="fill_blank"><UiLabel>填空题</UiLabel></SelectItem>
                    <SelectItem value="short_answer"><UiLabel>简答题</UiLabel></SelectItem>
                    <SelectItem value="code"><UiLabel>编程题</UiLabel></SelectItem>
                    <SelectItem value="essay"><UiLabel>论述题</UiLabel></SelectItem>
                    <SelectItem value="attachment"><UiLabel>实验题</UiLabel></SelectItem>
                  </SelectContent>
                </Select>
                <Select value={filterDifficulty} onValueChange={setFilterDifficulty}>
                  <SelectTrigger className="w-[120px]"><SelectValue placeholder={uiText("难度")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all"><UiLabel>全部难度</UiLabel></SelectItem>
                    <SelectItem value="easy"><UiLabel>简单</UiLabel></SelectItem>
                    <SelectItem value="medium"><UiLabel>中等</UiLabel></SelectItem>
                    <SelectItem value="hard"><UiLabel>困难</UiLabel></SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="divide-y">
            {pagedQuestions.map((q) => {
              const isSelected = selectedQuestions.some(s => s.id === q.id);
              return (
                <div key={q.id} className={isSelected?'bg-primary/5':'hover:bg-muted/50'}>
                  <label className="flex cursor-pointer items-start gap-3 px-4 py-3">
                    <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={isSelected} onChange={()=>toggleQuestion(q)}/>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-medium text-primary"><UiLabel>{typeLabels[q.question_type] || '其他题型'}</UiLabel></span>
                        <span><UiLabel>{difficultyLabels[q.difficulty]}</UiLabel></span>
                        {q.course?.name} {q.knowledge_point && <span>· {q.knowledge_point.name}</span>}
                      </span>
                      <span className="mt-1 block break-all text-sm leading-6">{q.content}</span>
                    </span>
                  </label>
                  <details className="ml-11 pr-4 pb-3 text-xs text-muted-foreground">
                    <summary className="cursor-pointer"><UiLabel>查看答案</UiLabel></summary>
                    <p className="mt-2 whitespace-pre-wrap break-all">{q.answer}</p>
                  </details>
                </div>
              );
            })}
            {filteredQuestions.length === 0 && (
              <p className="text-center text-sm text-muted-foreground py-8"><UiLabel>没有符合筛选条件的题目</UiLabel></p>
            )}
          </div>

            <div className="border-t px-4 py-3"><Pager page={safePage} total={filteredQuestions.length} size={PAGE_SIZE} onChange={setQuestionPage}/></div>
          </Card>
          <QuestionSelection questions={selectedQuestions} total={totalScore} scores={scores} onChange={setSelectedQuestions}
            onContinue={()=>{setCourseId(courseId || String(selectedQuestions[0].course_id));setStep(2);}}/>
        </div>}
      </div>

      {step === 2 && (
        <Card className=" w-full">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FeatureIcon name="work" className="size-6"/><UiLabel>作业信息设置</UiLabel>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2">
              <Label><UiLabel>作业标题</UiLabel> <span className="text-red-500">*</span></Label>
              <Input placeholder={uiText("例如：Python第一次作业：基础语法")} value={title} onChange={e => setTitle(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label><UiLabel>作业描述</UiLabel></Label>
              <Textarea placeholder="作业说明、要求等..." value={description} onChange={e => setDescription(e.target.value)} rows={3} />
            </div>
            <div className="space-y-2">
              <Label><UiLabel>所属课程</UiLabel> <span className="text-red-500">*</span></Label>
              <Select value={courseId} onValueChange={setCourseId}>
                <SelectTrigger><SelectValue placeholder={uiText("选择课程")} /></SelectTrigger>
                <SelectContent>
                  {courses.map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label><UiLabel>开始时间</UiLabel> <span className="text-red-500">*</span></Label>
                <Input type="datetime-local" aria-label={uiText("开始时间")} value={startTime} onChange={e => setStartTime(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label><UiLabel>截止时间</UiLabel> <span className="text-red-500">*</span></Label>
                <Input type="datetime-local" aria-label={uiText("截止时间")} value={endTime} onChange={e => setEndTime(e.target.value)} />
              </div>
            </div>
            <div className="space-y-2">
              <Label><UiLabel>批改方式</UiLabel></Label>
              <Select value={reviewMode} onValueChange={setReviewMode}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={uiText("选择批改方式")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto_judge"><UiLabel>自动判断（含主观题则需复核）</UiLabel></SelectItem>
                  <SelectItem value="teacher_review"><UiLabel>强制教师复核</UiLabel></SelectItem>
                  <SelectItem value="auto"><UiLabel>全自动批改</UiLabel></SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={peerReviewEnabled}
                    onChange={(e) => setPeerReviewEnabled(e.target.checked)}
                    className="accent-primary w-4 h-4"
                  />
                  <Users className="w-4 h-4" /> <UiLabel>开启学生互评（生生互评）</UiLabel>
                </label>
                {peerReviewEnabled && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground"><UiLabel>每份评</UiLabel></span>
                    <Input
                      type="number" min={1} max={10}
                      value={peerReviewCount}
                      onChange={(e) => setPeerReviewCount(Math.max(1, Math.min(10, parseInt(e.target.value) || 2)))}
                      className="w-16 h-8 text-center"
                    />
                    <span className="text-xs text-muted-foreground"><UiLabel>位同学</UiLabel></span>
                  </div>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                <UiLabel>学生对同学的主观题作答进行匿名互评，作为「互评参考」展示，不影响官方成绩（以你的批改成绩为准）。</UiLabel>
              </p>
            </div>
            {/* 防作弊监督配置 */}
            <div className="space-y-3 rounded-xl border border-border bg-muted/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!monitorDisabled && (disableCopy || disablePaste || enableFullscreen || disableDevtools)}
                    onChange={(e) => setMonitorDisabled(!e.target.checked)}
                    className="accent-primary w-4 h-4"
                  />
                  <ShieldCheck className="w-4 h-4 text-primary" /> <UiLabel>开启防作弊监督</UiLabel>
                  <span className="text-xs font-normal text-muted-foreground"><UiLabel>（作答时强制限制并记录行为）</UiLabel></span>
                </label>
              </div>
              {!monitorDisabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-1">
                  {[
                    { key: 'copy', label: '禁止复制', desc: '作答页禁用复制（含 Ctrl/Cmd+C）', value: disableCopy, set: setDisableCopy },
                    { key: 'paste', label: '禁止粘贴', desc: '作答页禁用粘贴（含 Ctrl/Cmd+V）', value: disablePaste, set: setDisablePaste },
                    { key: 'fullscreen', label: '强制全屏作答', desc: '引导学生进入全屏(F11)，退出切屏将被记录', value: enableFullscreen, set: setEnableFullscreen },
                    { key: 'devtools', label: '禁用开发者工具(F12)', desc: '拦截 F12 / Ctrl+Shift+I / 右键菜单', value: disableDevtools, set: setDisableDevtools },
                  ].map(opt => (
                    <label key={opt.key} className="flex items-start gap-2 rounded-lg border border-border bg-card p-2.5 cursor-pointer hover:border-primary/40 hover:shadow-sm transition-all">
                      <input
                        type="checkbox"
                        checked={opt.value}
                        onChange={(e) => opt.set(e.target.checked)}
                        className="accent-primary w-4 h-4 mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-foreground"><UiLabel>{opt.label}</UiLabel></div>
                        <div className="text-xs text-muted-foreground">{opt.desc}</div>
                      </div>
                    </label>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted-foreground pl-1">
                <UiLabel>开启后，系统始终记录作答用时、复制/粘贴次数与切屏行为供你复核；发布后可在「监控」中查看。</UiLabel>
              </p>
            </div>
            <div className="flex justify-between pt-4">
              {startTime && endTime && endTime<=startTime && <p role="alert" className="mr-auto text-sm text-destructive"><UiLabel>截止时间须晚于开始时间</UiLabel></p>}
              <Button variant="outline" onClick={() => setStep(1)}><UiLabel>上一步</UiLabel></Button>
              <Button onClick={() => setStep(3)} disabled={!title.trim() || !courseId || !startTime || !endTime || endTime <= startTime} className="gap-2">
                <UiLabel>下一步：预览发布</UiLabel>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 3 && (
        <div className="space-y-4 w-full">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FeatureIcon name="document" className="size-6"/><UiLabel>作业预览</UiLabel>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="p-4 bg-muted rounded-xl">
                <h2 className="break-all text-xl font-bold text-foreground"><UiLabel>{title || '未设置标题'}</UiLabel></h2>
                {description && <p className="break-all text-sm text-muted-foreground mt-1"><UiLabel>{description}</UiLabel></p>}
                <div className="flex items-center gap-4 mt-3">
                  <Badge variant="secondary" className="gap-1"><BookOpen className="w-3 h-3" /> {courses.find(c => String(c.id) === courseId)?.name || '未选择'}</Badge>
                  <Badge variant="secondary" className="gap-1"><Clock className="w-3 h-3" /> {startTime || '?'} ~ {endTime || '?'}</Badge>
                </div>
              </div>
              <div>
                <h3 className="font-semibold text-foreground mb-3"><UiLabel>已选</UiLabel> {selectedQuestions.length} <UiLabel>题 · 共</UiLabel> {totalScore} <UiLabel>分</UiLabel></h3>
                <div className="space-y-2">
                  {selectedQuestions.map((q, idx) => (
                    <div key={q.id} className="flex items-center gap-3 p-3 bg-muted/60 rounded-lg">
                      <span className="w-6 h-6 rounded-full bg-primary/10 text-primary text-xs flex items-center justify-center font-bold shrink-0">{idx + 1}</span>
                      <span className="text-sm text-foreground flex-1 line-clamp-1">{q.content}</span>
                      <Badge variant="secondary" className="text-xs"><UiLabel>{typeLabels[q.question_type]}</UiLabel></Badge>
                      <span className="shrink-0 text-sm text-muted-foreground">{scores[q.id]} <UiLabel>分</UiLabel></span>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(2)}><UiLabel>上一步</UiLabel></Button>
            <Button onClick={handleSubmit} disabled={submitting} className="gap-2">
              {submitting ? <><Loader2 className="w-4 h-4 animate-spin" /> <UiLabel>发布中...</UiLabel></> : '确认发布作业'}
            </Button>
          </div>
        </div>
      )}
    </PageFrame>
  );
}
