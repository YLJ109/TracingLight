import { isObjectiveType } from '@/lib/question-order';
import { htmlToPlainText } from '@/lib/rich-text';

// Keep the published order, even if objective and written questions alternate.
export function assignmentSections<T extends {question_type:string}>(questions:T[]) {
  const sections: {key:string;title:string;items:T[]}[] = [];
  for (const q of questions) {
    const objective = isObjectiveType(q.question_type);
    const key = objective ? 'objective' : 'subjective';
    const last = sections.at(-1);
    if (last?.key === key) last.items.push(q);
    else sections.push({key,title:objective?'客观题':'主观题',items:[q]});
  }
  return sections;
}

export function hasResponse(type:string, raw = ''):boolean {
  if (isObjectiveType(type)) return !!raw.trim();
  if (type !== 'attachment') return !!htmlToPlainText(raw);
  try {
    const parsed = JSON.parse(raw);
    return (Array.isArray(parsed?.files) && parsed.files.length > 0)
      || Object.values(parsed?.template ?? {}).some(v=>typeof v === 'string' && !!v.trim());
  } catch {
    return false;
  }
}
