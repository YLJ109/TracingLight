import type { APINode, GraphData } from './knowledge-tree';
import { classifyMastery } from './domain';

type TopicNode = Pick<APINode,'id'|'name'|'mastery'|'pending'|'course_id'|'is_leaf'>;

export function buildLearningPath<T extends TopicNode>(
  nodes: T[], edges: Pick<GraphData['edges'][number], 'source'|'target'|'type'>[], courseId: number, focus?: string,
) {
  const topics = nodes.filter(n => n.course_id === courseId && n.is_leaf);
  const byId = new Map(topics.map(n => [n.id,n]));
  const required = new Map(topics.map(n => [n.id,new Set<string>()]));
  for (const {type,source,target} of edges) {
    if (type === 'prerequisite' && source !== target && byId.has(source)) required.get(target)?.add(source);
  }
  // Rank requested and unresolved topics first. For each goal, visit its unfinished prerequisites first.
  const pending = (n:T) => n.pending ?? 0;
  const finished = (n:T) => classifyMastery(n.mastery)==='mastered' && !pending(n);
  const priority = (n:T) => n.id===focus ? 0 : pending(n) ? 1 : finished(n) ? 4 : n.mastery===null ? 3 : 2;
  topics.sort((a,b) => priority(a)-priority(b) || pending(b)-pending(a) || (a.mastery??0)-(b.mastery??0));
  const result: {node:T; prerequisites:string[]; preparesFor?:string; finished:boolean}[] = [];
  const visiting = new Set<string>();
  const seen = new Set<string>();
  function visit(node:T, preparesFor?:string) {
    if (seen.has(node.id) || visiting.has(node.id)) return;
    visiting.add(node.id);
    const prerequisites:string[] = [];
    for (const id of required.get(node.id) ?? []) {
      const base=byId.get(id)!;
      if (visiting.has(id)) continue;
      if (!finished(base)) visit(base,node.name);
      prerequisites.push(base.name);
    }
    visiting.delete(node.id);
    seen.add(node.id);
    result.push({node,preparesFor,prerequisites,finished:finished(node)});
  }
  for (const topic of topics) visit(topic);
  return result;
}
