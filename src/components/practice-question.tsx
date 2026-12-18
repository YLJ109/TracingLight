import { useUiText } from '@/i18n/locale';
import { Input } from '@/components/ui/input';

interface PracticeQuestionProps {
  q: { index: number; content: string; options: Record<string, string> | null };
  step: number;
  count: number;
  answer: string;
  onAnswer: (value: string) => void;
}

export function PracticeQuestion({ q, step, count, answer, onAnswer }: PracticeQuestionProps) {
  const uiText=useUiText();
  return (
    <>
      <div className="flex items-center gap-2">
        <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full bg-teal-500 rounded-full transition-all" style={{ width: `${((step + 1) / count) * 100}%` }} />
        </div>
        <span className="text-xs text-slate-400 shrink-0">{step + 1} / {count}</span>
      </div>
      <div className="border border-slate-200 rounded-xl p-3 space-y-2">
        <p className="text-sm font-medium text-slate-800">{q.index + 1}. {q.content}</p>
        {q.options ? (
          <div className="grid gap-1.5">
            {Object.entries(q.options).map(([k, v]) => (
              <label key={k} className={`flex items-center gap-2 text-sm rounded-lg border px-2 py-1.5 cursor-pointer transition-colors ${answer === k ? 'border-teal-400 bg-teal-50' : 'border-slate-100 hover:bg-slate-50'}`}>
                <input
                  type="radio"
                  name={`q_${q.index}`}
                  checked={answer === k}
                  onChange={() => onAnswer(k)}
                />
                <span><b>{k}.</b> {v}</span>
              </label>
            ))}
          </div>
        ) : (
          <Input
            placeholder={uiText("请输入答案")}
            value={answer || ''}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onAnswer(e.target.value)}
          />
        )}
      </div>
    </>
  );
}
