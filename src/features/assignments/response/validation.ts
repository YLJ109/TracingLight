import { isObjectiveType } from '@/lib/question-order';
import { htmlToPlainText, sanitizeRichHTML } from '@/lib/rich-text';
import type { QuestionDetail } from './types';

export function serializeAnswer(type: string, value: string) {
  return type === 'attachment' || isObjectiveType(type) ? value : sanitizeRichHTML(value);
}

export function answerProblem(q: Pick<QuestionDetail, 'question_type'|'max_select'|'min_select'|'min_chars'|'max_chars'>, value: string) {
  if (q.question_type === 'multi_choice' || q.question_type === 'multiple_choice') {
    const count = value.split(',').filter(Boolean).length;
    if (q.max_select != null && count > q.max_select) return `最多选择 ${q.max_select} 项，当前已选 ${count} 项`;
    if (q.min_select != null && count < q.min_select) return `至少选择 ${q.min_select} 项，当前已选 ${count} 项`;
  }
  if (!isObjectiveType(q.question_type) && q.question_type !== 'attachment') {
    const length = htmlToPlainText(value).length;
    if (q.max_chars != null && length > q.max_chars) return `最多填写 ${q.max_chars} 字，当前 ${length} 字`;
    if (q.min_chars != null && length > 0 && length < q.min_chars) return `至少填写 ${q.min_chars} 字，当前 ${length} 字`;
  }
}
