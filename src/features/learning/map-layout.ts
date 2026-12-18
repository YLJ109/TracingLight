export interface MapItem {
  id: string;
  name: string;
  detail?: string;
  mastery?: number | null;
  tone?: string;
  children?: MapItem[];
  hidden?: boolean;
  ordinal?: number;
  relations?: string[];
}

export interface PositionedItem {
  item: MapItem;
  x: number;
  y: number;
  w: number;
  h: number;
  level: number;
  branch: number;
  parent?: PositionedItem;
}

// All coordinates are in canvas units. Keep chapter order stable when a branch is folded.
export function mapLayout(root: MapItem, width: number, height: number, relations = false) {
  const stacked = width < 720 && !relations;
  const center: PositionedItem = { item: root, x: 0, y: 0, w: stacked ? 284 : 164, h: 76, level: 0, branch: -1 };
  const nodes = [center];
  const branches = root.children ?? [];
  const split = stacked ? branches.length : Math.ceil(branches.length / 2);
  let cursor = 68;
  for (const [index, group] of [branches.slice(0, split), branches.slice(split)].entries()) {
    const sign = index === 0 ? 1 : -1;
    const sizes = group.map(item => relations ? 144 : Math.max(112, (item.children?.length ?? 0) * 58 + 38));
    let top = -sizes.reduce((sum, h) => sum + h, 0) / 2;
    group.forEach((item, i) => {
      const branch = (item.ordinal ?? (i + 1 + index * split)) - 1;
      const chapter: PositionedItem = {
        item, branch, level: 1, parent: center,
        x: stacked ? 0 : sign * (relations ? 278 : 222),
        y: stacked ? cursor + 26 : top + sizes[i] / 2,
        w: stacked ? 284 : relations ? 232 : 184, h: stacked ? 52 : relations ? 84 : 64,
      };
      nodes.push(chapter);
      top += sizes[i];
      cursor += 62;
      const leaves = item.children ?? [];
      leaves.forEach((leaf, j) => {
        nodes.push({
          item: leaf, branch, level: 2, parent: chapter,
          x: stacked ? 16 : sign * 460,
          y: stacked ? cursor + 23 : chapter.y + (j - (leaves.length - 1) / 2) * 58,
          w: stacked ? 252 : 206, h: 46,
        });
        cursor += 54;
      });
      cursor += 14;
    });
  }
  const left = Math.min(...nodes.map(n => n.x - n.w / 2));
  const right = Math.max(...nodes.map(n => n.x + n.w / 2));
  const top = Math.min(...nodes.map(n => n.y - n.h / 2));
  const bottom = Math.max(...nodes.map(n => n.y + n.h / 2));
  const fit = Math.min((width - 40) / (right - left), (height - 48) / (bottom - top), 1.18);
  const scale = stacked ? Math.min(1.2, Math.max(0.7, (width - 32) / center.w)) : Math.max(0.15, fit);
  const dx = width / 2 - (right + left) / 2 * scale;
  const dy = stacked ? 18 - top * scale : height / 2 - (bottom + top) / 2 * scale;
  return { nodes, stacked, dx, dy, scale };
}

export function connector(node: PositionedItem, stacked: boolean) {
  const a = node.parent!;
  if (stacked) {
    const x = -126;
    const start = a.y + a.h / 2;
    if (node.level === 1) return `M${x},${node.y - node.h / 2 - 22} V${node.y - node.h / 2}`;
    return `M${x},${start} V${node.y - 10} Q${x},${node.y} ${x + 10},${node.y} H${node.x - node.w / 2}`;
  }
  const sign = Math.sign(node.x);
  const start = a.x + sign * a.w / 2;
  const end = node.x - sign * node.w / 2;
  const mid = (start + end) / 2;
  return `M${start},${a.y} C${mid},${a.y} ${mid},${node.y} ${end},${node.y}`;
}
