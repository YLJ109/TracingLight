import { choiceOptions } from '@/lib/student-assignment';

/** Keep the submitted key separate from text supplied by the question bank. */
export function questionOptions(raw: unknown) {
  return choiceOptions(raw).map((option, index) => {
    const fallback = String.fromCharCode(65 + index);
    const item = typeof option === 'object' && option !== null
      ? option as {label?:string; key?:string; text?:string} : undefined;
    const text = String(item?.text ?? item?.label ?? item?.key ?? option ?? '');
    const prefix = text.match(/^([A-Z])[.、．)]\s*/);
    const key = item?.label || item?.key || prefix?.[1] || fallback;
    return { key, text: prefix && prefix[1] === key ? text.slice(prefix[0].length) : text };
  });
}
