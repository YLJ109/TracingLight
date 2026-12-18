export interface APINode {
  id: string; dbId: number; name: string; node_level: number;
  is_leaf: boolean; child_count: number; symbolSize: number; color: string; itemStyle: unknown;
  group_color: string; knowledge_point_id: number | null; course_id: number;
  mastery: number | null; mastery_color: string | null; mastery_label: string | null;
  mastery_detail: { avg: number; total: number; mastered: number; pending: number; level: string } | null;
  description?: string;
  pending?: number;
  material_id?: number;
}
interface APIEdge { source: string; target: string; type: string; lineStyle: unknown; description?: string; }
interface ChapterInfo { id: string; name: string; group_color: string; sections: unknown[]; }
export interface GraphData {
  course: { id: number; name: string; short_name: string };
  nodes: APINode[]; edges: APIEdge[];
  totalNodes: number; totalEdges: number;
  chapters: ChapterInfo[];
  masteryStats: { mastered: number; basics: number; weak: number; unlearned: number; total: number };
}

export interface Branch extends APINode {
  children?: Branch[];
  hidden?: Branch[];
}

export function buildTree(graph: GraphData, depth: number): Branch | null {
  const root = graph.nodes.find(n => n.node_level === 0);
  if (!root) return null;
  const nodes = new Map(graph.nodes.map(n => [n.id,n]));
  const links = new Map<string,string[]>();
  for (const edge of graph.edges) {
    if (edge.type !== 'belong_to') continue;
    const ids = links.get(edge.source) ?? [];
    ids.push(edge.target);
    links.set(edge.source,ids);
  }
  const visited = new Set<string>();
  function build(node: APINode, level: number): Branch {
    visited.add(node.id);
    const children: Branch[] = [];
    for (const id of links.get(node.id) ?? []) {
      const child = nodes.get(id);
      if (child && !visited.has(id)) children.push(build(child, level + 1));
    }
    if (!children.length) return {...node};
    return level >= depth ? {...node, hidden:children} : {...node, children};
  }
  return build(root,0);
}

export function toggleBranch(node: Branch) {
  [node.children,node.hidden] = [node.hidden,node.children];
}

export function revealNode(node: Branch, id: string): boolean {
  if (node.id === id) return true;
  for (const child of node.children ?? node.hidden ?? []) {
    if (revealNode(child,id)) {
      if (node.hidden) toggleBranch(node);
      return true;
    }
  }
  return false;
}
