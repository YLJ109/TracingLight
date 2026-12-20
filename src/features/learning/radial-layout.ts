import { cluster, type HierarchyPointNode } from 'd3';
import { classifyMastery, type MasteryLevel } from '@/lib/domain';
import type { Branch, GraphData } from '@/lib/knowledge-tree';

type Node = HierarchyPointNode<Branch>;
type Point = [number, number];

/** Keep the paths to matching knowledge points, even when their chapters are collapsed. */
export function radialGraph(graph: GraphData, filter: MasteryLevel | 'all') {
  if (filter === 'all') return graph;
  const parent = new Map(graph.edges.filter(e => e.type === 'belong_to').map(e => [e.target, e.source]));
  const keep = new Set<string>();
  for (const node of graph.nodes) {
    if (!node.is_leaf || classifyMastery(node.mastery) !== filter) continue;
    let id: string | undefined = node.id;
    while (id && !keep.has(id)) {
      keep.add(id);
      id = parent.get(id);
    }
  }
  return { ...graph, nodes: graph.nodes.filter(n => !n.node_level || keep.has(n.id)) };
}

export function overviewDepth(graph: GraphData, compact: boolean) {
  const capacity = compact ? 17 : 40;
  if (graph.nodes.filter(n => n.is_leaf).length <= capacity) return 3;
  return graph.nodes.filter(n => n.node_level === 2).length <= capacity ? 2 : 1;
}

export function badgeRadius(node: Node) {
  if (!node.depth) return 51;
  if (node.data.is_leaf) return 10;
  return node.depth === 1 ? 17 : 13;
}

export function radialLayout(root: Node, width: number, height: number) {
  const compact = width < 680;
  const labelWidth = compact ? Math.max(62, Math.min(110, width * 0.19)) : 154;
  const pad = labelWidth + 39;
  const outer = Math.max(100, Math.min(width / 2 - pad, height / 2 - 50));
  const points = new Map<string, Point>();
  const labels = new Map<string, Point>();
  const rings: number[] = [];
  const tau = 2 * Math.PI;
  cluster<Branch>().size([tau, 1]).separation((a, b) => a.parent === b.parent ? 1 : 1.18)(root);
  const nodes = root.descendants();
  // A folded branch stays on the perimeter. Reserve space on the inner rings
  // for adjacent badges, including the pair spanning twelve o'clock.
  const level = (n: Node) => n.children ? n.depth : root.height;
  let previous = 51;
  for (let i = 1; i <= root.height; i++) {
    const row = nodes.filter(n => level(n) === i).sort((a, b) => a.x - b.x);
    let r = Math.max(previous + 45, outer * i / root.height);
    if (row.length > 1) row.forEach((node, j) => {
      const next = row[(j + 1) % row.length];
      const angle = next.x - node.x + (j === row.length - 1 ? tau : 0);
      r = Math.max(r, (badgeRadius(node) + badgeRadius(next) + 7) / (2 * Math.sin(angle / 2)));
    });
    rings.push(r);
    previous = r;
  }
  for (const n of nodes) {
    n.y = n.depth ? rings[level(n) - 1] : 0;
    points.set(n.data.id, [n.y * Math.sin(n.x), -n.y * Math.cos(n.x)]);
  }
  const radius = rings.at(-1) ?? 51;
  const edge = radius + 28;
  // Project labels onto a larger circle. Only displace the crowded poles.
  for (const side of [-1, 1]) {
    const row = root.leaves().filter(n => n.depth && (points.get(n.data.id)![0] < 0 ? -1 : 1) === side)
      .sort((a, b) => points.get(a.data.id)![1] - points.get(b.data.id)![1]);
    let last = -edge - 18;
    row.forEach((node, i) => {
      const [x, y] = points.get(node.data.id)!;
      const ly = Math.min(edge - 18 * (row.length - 1 - i), Math.max(y * edge / radius, last + 18));
      last = ly;
      const lx = Math.max(Math.abs(x) + badgeRadius(node) + 9, Math.sqrt(Math.max(0, edge ** 2 - ly ** 2)));
      labels.set(node.data.id, [side * lx, ly]);
    });
  }
  const fit = Math.min(1, width / (2 * (radius + pad)), height / (2 * (radius + 50)));
  return { points, labels, rings, fit, labelWidth };
}
