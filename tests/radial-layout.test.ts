import test from 'node:test';
import assert from 'node:assert/strict';
import { hierarchy, type HierarchyPointNode } from 'd3';
import { buildTree, revealNode, toggleBranch, type Branch, type GraphData } from '../src/lib/knowledge-tree';
import { badgeRadius, overviewDepth, radialGraph, radialLayout } from '../src/features/learning/radial-layout';

function course() {
  const graph: GraphData = {
    course: { id: 1, name: '课程', short_name: '课程' }, nodes: [], edges: [], chapters: [],
    totalNodes: 0, totalEdges: 0, masteryStats: { total: 0, mastered: 0, unlearned: 0, basics: 0, weak: 0 },
  };
  function add(id: string, level: number, parent?: string) {
    const dbId = graph.nodes.length;
    graph.nodes.push({ id, name: id, dbId, node_level: level, is_leaf: level === 3,
      child_count: 0, symbolSize: 0, color: '', itemStyle: {}, group_color: '', knowledge_point_id: null,
      course_id: 1, mastery: id === '2-0-0' ? 42 : null, mastery_color: null, mastery_label: null, mastery_detail: null });
    if (parent) graph.edges.push({ source: parent, target: id, type: 'belong_to', lineStyle: {} });
  }
  add('course', 0);
  for (let i = 0; i < 15; i++) {
    add(String(i), 1, 'course');
    for (let j = 0; j < (i < 3 ? 3 : 2); j++) {
      add(i+'-'+j, 2, String(i));
      for (let k = 0; k < (i < 6 ? 7 : 6); k++) add([i,j,k].join('-'), 3, i+'-'+j);
    }
  }
  return graph;
}

test('环图按容量展示，非命中分支不占筛选后的空间', () => {
  const graph = course();
  assert.equal(overviewDepth(graph, false), 2);
  assert.equal(overviewDepth(graph, true), 1);
  const weak = radialGraph(graph, 'weak');
  assert.equal(overviewDepth(weak, true), 3);
  assert.deepEqual(weak.nodes.map(n => n.id), ['course','2','2-0','2-0-0']);
  assert.equal(radialGraph(graph, 'mastered').nodes.length, 1);
  assert.equal(graph.nodes.length, 262);
});

test('环图缩放适配横竖屏，折叠、定位和全部展开时标签及节点均不相交', () => {
  const graph = course();
  const branch = buildTree(graph, 1)!;
  function verify(root: Branch) {
    for (const [width, height] of [[320, 456], [1220, 489], [1760, 801]]) {
      const h = hierarchy(root) as HierarchyPointNode<Branch>;
      const { points, labels, fit, labelWidth } = radialLayout(h, width, height);
      const nodes = h.descendants();
      for (const [i, n] of nodes.entries()) {
        const [x, y] = points.get(n.data.id)!;
        for (const m of nodes.slice(i+1)) {
          const [u, v] = points.get(m.data.id)!;
          assert.ok(Math.hypot(x-u, y-v) >= badgeRadius(n)+badgeRadius(m));
        }
      }
      const anchors = [...labels.values()];
      for (const [i, [x,y]] of anchors.entries()) {
        assert.ok((Math.abs(x)+labelWidth)*fit < width/2 && (Math.abs(y)+8)*fit < height/2);
        for (const [u,v] of anchors.slice(i+1)) assert.ok(x*u < 0 || Math.abs(y-v) > 17);
      }
    }
  }
  verify(branch);
  assert.ok(revealNode(branch, '2-0-0'));
  verify(branch);
  toggleBranch(branch);
  verify(branch);
  verify(buildTree(graph, 3)!);
});
