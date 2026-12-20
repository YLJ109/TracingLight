import RichContentView from '@/components/rich-content-view';
import { isProgramming } from './take-types';

/** Source code is literal text, even if it contains markup or comparison operators. */
export function ReviewContent({ type, value, reference = false }: {
  type: string;
  value: string;
  reference?: boolean;
}) {
  if (isProgramming(type)) {
    return <pre className="my-1 whitespace-pre-wrap break-words font-mono text-sm leading-6 [overflow-wrap:anywhere]"><code>{value}</code></pre>;
  }
  return reference ? <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{value}</span> : <RichContentView content={value} />;
}
