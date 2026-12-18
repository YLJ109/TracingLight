export type ReviewTopic = { id:number; name:string; earned:number; full:number; missed:number[] };
type Item = {
  question: {knowledge_point_id:number} | null;
  knowledge_point_name:string;
  grading: {status:string|null; total_score:number|null; full_score:number} | null;
};

/** Only published and completed marks contribute. Question positions follow the student's paper. */
export function reviewTopics(items: Item[]) {
  const topics = new Map<number, ReviewTopic>();
  items.forEach(({question,knowledge_point_name:name,grading:g},i) => {
    if (!question || !name || g?.status !== 'completed' || g.total_score == null || g.full_score <= 0) return;
    const id = question.knowledge_point_id;
    const topic = topics.get(id) ?? {id,name,earned:0,full:0,missed:[] as number[]};
    topic.earned += g.total_score;
    topic.full += g.full_score;
    if (g.total_score < g.full_score) topic.missed.push(i+1);
    topics.set(id,topic);
  });
  return [...topics.values()].filter(t=>t.missed.length)
    .sort((a,b)=>(b.full-b.earned)-(a.full-a.earned) || a.missed[0]-b.missed[0])
    .map(t=>({...t,earned:Number(t.earned.toFixed(2)),full:Number(t.full.toFixed(2))}));
}
