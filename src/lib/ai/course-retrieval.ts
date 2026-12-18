export interface CourseSource {
  kind: '课件' | '知识点';
  id: number;
  course: number;
  title: string;
  text: string | null;
  review: boolean;
}

function vector(text: string) {
  const counts = new Map<string, number>();
  const add = (term: string) => counts.set(term, (counts.get(term) ?? 0) + 1);
  for (const word of text.normalize('NFKC').toLowerCase().match(/[a-z0-9][a-z0-9+#_]*|[\u3400-\u9fff]+/g) ?? []) {
    if (/^[a-z0-9]/.test(word)) add(word);
    else for (let i = 1; i < word.length; i++) add(word.slice(i - 1, i + 1));
  }
  return counts;
}

// Compute document frequencies only within this learner's authorized corpus.
export function rankCourseSources(message: string, sources: CourseSource[]) {
  const query = vector(message);
  if (!query.size) return [];
  const frequency = new Map<string,number>();
  const chunks = sources.flatMap(source => {
    const text = (source.text ?? '').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
    const title = vector(source.title);
    const parts = [];
    for (let start = 0; ; start += 420) {
      const excerpt = text.slice(start, start + 500);
      const terms = vector(excerpt);
      for (const [term,n] of title) terms.set(term, (terms.get(term) ?? 0) + 3*n);
      for (const term of terms.keys()) frequency.set(term,(frequency.get(term) ?? 0) + 1);
      parts.push({source,excerpt,terms,start});
      if (start + 500 >= text.length) break;
    }
    return parts;
  });
  const weight = (term:string, n:number) => (1 + Math.log(n)) *
    (1 + Math.log((1 + chunks.length) / (1 + (frequency.get(term) ?? 0))));
  let norm = 0;
  for (const [term,n] of query) norm += weight(term,n) ** 2;
  const best = new Map<string, {source:CourseSource; excerpt:string; score:number; start:number}>();
  for (const {source,excerpt,terms,start} of chunks) {
    let dot = 0, length = 0;
    for (const [term,n] of terms) {
      const w = weight(term,n);
      length += w*w;
      const count = query.get(term);
      if (count) dot += w * weight(term,count);
    }
    if (!dot) continue;
    const score = dot / Math.sqrt(norm * length) * (source.review ? 1.1 : 1);
    const key = source.kind + source.id;
    if (score > (best.get(key)?.score ?? 0)) best.set(key,{ source, excerpt, score, start });
  }
  return [...best.values()].sort((a,b) => b.score-a.score || a.source.id-b.source.id).slice(0,5);
}

type DenseHit = { index: number; offset: number; score: number };

export function combineRanks(message: string, sources: CourseSource[], hits: DenseHit[]) {
  const lexical = rankCourseSources(message, sources);
  const ranked = new Map(lexical.map(row => [row.source, { ...row, score: 0.6 * row.score }]));
  const minimum = Math.max(0.40, (hits[0]?.score ?? 0) - 0.10);
  for (const hit of hits) {
    const source = sources[hit.index];
    const prior = ranked.get(source);
    if (!source || (!prior && hit.score < minimum)) continue;
    const score = (prior?.score ?? 0) + 0.4 * Math.max(0, hit.score);
    if (prior) prior.score = score;
    else {
      const start = Math.max(0,hit.offset - 40);
      ranked.set(source, { source, score, start, excerpt:(source.text ?? '').slice(start,start+500) });
    }
  }
  return [...ranked.values()].sort((a,b) => b.score-a.score || a.source.id-b.source.id).slice(0,5);
}
