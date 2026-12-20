import RichContent from '@/components/rich-content';
import { Label as UiLabel, useUiText } from '@/i18n/locale';
import dynamic from 'next/dynamic';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { questionTypeLabel } from '@/lib/labels';
import { python } from '@codemirror/lang-python';
import { Check,X,CornerDownRight,Flag } from 'lucide-react';
import RichAnswer from '@/components/rich-answer';
import { htmlToPlainText } from '@/lib/rich-text';
import { isMultiQ,isSubjective,isProgramming,type QuestionItem,type QOpt,type TakeData } from './take-types';
import type { ExamSession } from './use-exam-session';

// 编程题代码编辑器：SSR 关闭（依赖浏览器 DOM），等宽 + 行号 + Python 高亮
const CodeMirror = dynamic(() => import('@uiw/react-codemirror').then((m) => m.default), { ssr: false, loading: () => <div className="h-[260px] rounded-lg border border-slate-200 grid place-items-center text-muted-foreground text-sm"><UiLabel>编辑器加载中…</UiLabel></div> });

export function ExamPaper({session,data}:{session:ExamSession;data:TakeData}){
  const uiText=useUiText();
  const {answers,setAnswers,marked,setMarked,activeQId,setActiveQId,displayNum,sections}=session;
  const qById = new Map(data.questions.map((q) => [q.id, q]));
  const renderOptions = (q: QuestionItem) => {
    const opts = q.options || [];
    const paper = data.paper.find((p) => p.id === q.id);
    const order = paper?.optionLayout && paper.optionLayout.length ? paper.optionLayout : opts.map((o) => o.key);
    const display = order.map((k) => opts.find((o) => o.key === k)).filter(Boolean) as QOpt[];
    const isMulti = isMultiQ(q.question_type);

    if (q.question_type === 'judgment' && opts.length === 0) {
      return ['正确', '错误'].map((val) => {
        const sel = (answers[q.id] ?? '') === val;
        const Ok = val === '正确';
        return (
          <button key={val} aria-pressed={sel} type="button" onClick={() => setAnswers((p) => ({ ...p, [q.id]: val }))}
            className={`px-5 py-2.5 rounded-xl border text-sm font-medium transition-all flex items-center gap-2 ${sel ? (Ok ? 'border-emerald-500 bg-emerald-50 text-emerald-700 shadow-sm' : 'border-rose-500 bg-rose-50 text-rose-700 shadow-sm') : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:shadow-sm'}`}>
            {Ok ? <Check className="w-4 h-4" /> : <X className="w-4 h-4" />}{val}
          </button>
        );
      });
    }
    const cur = (answers[q.id] ?? '').split(',').filter(Boolean);
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {display.map((o) => {
          const sel = isMulti ? cur.includes(o.key) : (answers[q.id] ?? '') === o.key;
          const letter = o.key;
          return (
            <button key={o.key} aria-pressed={sel} type="button"
              onClick={() => setAnswers((p) => {
                if (isMulti) {
                  const c = cur;
                  const next = c.includes(o.key) ? c.filter((k) => k !== o.key) : [...c, o.key];
                  return { ...p, [q.id]: next.join(',') };
                }
                return { ...p, [q.id]: o.key };
              })}
              className={`group flex items-center gap-3 p-3 rounded-lg border text-left text-sm transition-all ${sel ? 'border-primary bg-accent text-accent-foreground shadow-sm' : 'border-slate-200 text-foreground hover:border-primary hover:bg-accent/40'}`}>
              <span className={`w-7 h-7 rounded-lg grid place-items-center text-xs font-bold shrink-0 transition-colors ${sel ? 'bg-primary text-white' : 'bg-slate-100 text-muted-foreground group-hover:bg-accent group-hover:text-primary'}`}>{letter}</span>
              <span className="flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{o.text}</span>
              {sel && <Check className="w-4 h-4 text-primary shrink-0" />}
            </button>
          );
        })}
      </div>
    );
  };

  // 主观题作答组件
  const renderSubjective = (q: QuestionItem) => {
    if (isProgramming(q.question_type)) {
      return (
        <div className="rounded-xl overflow-hidden border border-slate-200">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-800 text-slate-100 text-xs">
            <CornerDownRight className="w-3.5 h-3.5 text-emerald-400" />
            <span><UiLabel>{q.question_type === 'programming' ? 'Python' : '代码'}</UiLabel> <UiLabel>· 代码编辑器</UiLabel></span>
            <span className="ml-auto text-muted-foreground"><UiLabel>支持行号 / Tab 缩进 / 语法高亮</UiLabel></span>
          </div>
          <CodeMirror
            value={answers[q.id] ?? ''}
            height="280px"
            extensions={[python()]}
            onChange={(val) => setAnswers((p) => ({ ...p, [q.id]: val }))}
            basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: true, indentOnInput: true, autocompletion: false }}
          />
        </div>
      );
    }
    // 简答 / 论述：富文本作答（对齐作业组件，支持加粗/代码块/公式/表格/图片上传）
    const isEssay = q.question_type === 'essay';
    const wc = htmlToPlainText(answers[q.id] ?? '').replace(/\s/g, '').length;
    return (
      <div>
        <RichAnswer
          value={answers[q.id] ?? ''}
          onChange={(html) => setAnswers((p) => ({ ...p, [q.id]: html }))}
          placeholder={uiText(isEssay ? '请围绕要点展开论述，支持加粗、代码块、公式（$..$）与图片上传…' : '请输入答案，支持加粗、代码块、公式（$..$）与图片上传…')}
        />
        <div className="flex items-center justify-end mt-1.5">
          <span className={`text-xs ${wc === 0 ? 'text-slate-300' : wc >= (isEssay ? 300 : 200) ? 'text-emerald-600' : 'text-muted-foreground'}`}>
            <UiLabel>已输入</UiLabel> {wc} <UiLabel>字</UiLabel>
          </span>
        </div>
      </div>
    );
  };

  return <>
          {sections.map((sec) => {
            const secScore = sec.items.reduce((s, it) => s + (qById.get(it.id)?.full_score ?? 0), 0);
            return (
              <div key={sec.key} className="space-y-4">
                <div className="flex items-center gap-2 pt-1">
                  <div className={`w-1.5 h-5 rounded-full ${sec.key === 'objective' ? 'bg-primary' : 'bg-teal-500'}`} />
                  <span className="font-semibold text-foreground"><UiLabel>{sec.title}</UiLabel></span>
                  <span className="text-xs text-muted-foreground">{sec.items.length}<UiLabel>题 · 共</UiLabel>{secScore}<UiLabel>分</UiLabel></span>
                  <span className={`ml-auto text-xs px-2 py-0.5 rounded-full ${sec.key === 'objective' ? 'bg-accent text-primary' : 'bg-teal-50 text-teal-600'}`}>
                    <UiLabel>{sec.key === 'objective' ? '系统自动评分' : '教师批改'}</UiLabel>
                  </span>
                </div>
                {sec.items.map((p) => {
                  const q = qById.get(p.id);
                  if (!q) return null;
                  const isActive = activeQId === p.id;
                  return (
                    <Card key={p.id} id={`exam-q-${p.id}`}
                      tabIndex={-1} onFocus={()=>setActiveQId(p.id)} onClick={() => setActiveQId(p.id)}
                      className={`min-w-0 py-0 scroll-mt-28 transition-colors ${isActive ? 'border-primary' : 'hover:border-primary/40'}`}>
                      <CardContent className="p-4 sm:p-5">
                        <div className="flex items-start gap-3">
                          <div className="flex flex-col items-center gap-0.5 shrink-0">
                            <div className={`w-8 h-8 rounded-lg text-white text-sm font-bold flex items-center justify-center ${sec.key === 'objective' ? 'bg-primary' : 'bg-primary'}`}>{displayNum[p.id]}</div>
                            {isActive && <span className="text-[9px] text-primary font-medium"><UiLabel>当前</UiLabel></span>}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-2 flex-wrap">
                              <Badge className="text-xs bg-teal-50 text-teal-600"><UiLabel>{questionTypeLabel(q.question_type)}</UiLabel></Badge>
                              <span className="text-xs text-muted-foreground">{(q.full_score ?? 0) % 1 === 0 ? q.full_score : q.full_score.toFixed(1)}<UiLabel>分</UiLabel></span>
                              <button type="button" aria-label={uiText(marked[q.id]?"取消标记":"标记")} onClick={(e) => { e.stopPropagation(); setActiveQId(q.id); setMarked((p2) => ({ ...p2, [q.id]: !p2[q.id] })); }}
                                className={`ml-auto flex items-center gap-1 text-xs px-2 py-1 rounded-full transition-colors ${marked[q.id] ? 'bg-amber-100 text-amber-700' : 'text-muted-foreground hover:text-amber-600'}`}>
                                <Flag className="w-3.5 h-3.5" /><UiLabel>{marked[q.id] ? '已标记' : '标记'}</UiLabel>
                              </button>
                            </div>
                            <div className="mb-4"><RichContent content={q.content} className="text-sm text-foreground leading-relaxed" /></div>
                            {q.question_type === 'fill_blank' ? (
                              <input
                                className="w-full p-2.5 rounded-lg border border-slate-200 text-sm focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                                placeholder={uiText("请输入答案…")} value={answers[q.id] ?? ''}
                                onChange={(e) => setAnswers((p2) => ({ ...p2, [q.id]: e.target.value }))}
                                onClick={(e) => e.stopPropagation()}
                              />
                            ) : isSubjective(q.question_type) ? (
                              renderSubjective(q)
                            ) : (
                              renderOptions(q)
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            );
          })}
  </>;
}
