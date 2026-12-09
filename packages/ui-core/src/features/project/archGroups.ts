/**
 * Fold a crowded column of one repo into folders.
 *
 * Each (repo, layer) cell with more than ``GROUP_AT`` boxes is split by
 * the folders its files live in: the first folder where the paths part
 * ways becomes one box per folder (``services/``, ``components/`` …).
 * Opening a folder shows what is inside, folded again one level deeper.
 * Edges between merged boxes merge too (weights add up, self-loops
 * drop), and the symbol index points at the folder, so live activity
 * still lights the right box. Tables keep their own boxes: they sit
 * inside a database frame.
 */
import type { ArchCluster, ArchEdge, ArchitectureView } from '../../api/client';

export const GROUP_AT = 6;

export const isGroup = (id: string) => id.startsWith('group:');

export type Grouped = {
  view: ArchitectureView;
  /** group id → how many modules it folds. */
  sizes: Map<string, number>;
};

/** Folders of the box's file: ``src/app/services/x.service.ts`` → ``[src, app, services]``. */
function folders(c: ArchCluster): string[] {
  const file = c.members.find((m) => m.file)?.file;
  if (file) return file.split('/').slice(0, -1).filter(Boolean);
  const path = c.module.split('::').pop() ?? '';
  return path.split('.').slice(0, -1);
}

export function groupView(view: ArchitectureView, hidden: Set<string>, opened: Set<string>): Grouped {
  const sizes = new Map<string, number>();
  const visible = view.nodes.filter((c) => !c.repo || !hidden.has(c.repo));
  const cells = new Map<string, ArchCluster[]>();
  for (const c of visible) {
    if (c.layer === 'data') continue;
    const key = `${c.layer}\u0000${c.repo ?? ''}`;
    cells.set(key, [...(cells.get(key) ?? []), c]);
  }

  const into = new Map<string, string>();
  const groups: ArchCluster[] = [];

  // ``depth`` is the folder level being split. A level where every box
  // shares the folder says nothing, so the split moves one level down.
  const split = (boxes: ArchCluster[], depth: number) => {
    const paths = new Map(boxes.map((c) => [c.id, folders(c)]));
    let level = depth;
    while (level < 12) {
      const names = new Set<string | undefined>(boxes.map((c) => paths.get(c.id)![level]));
      if (names.size > 1 || names.has(undefined)) break;
      level += 1;
    }
    const buckets = new Map<string, ArchCluster[]>();
    for (const c of boxes) {
      const name = paths.get(c.id)![level];
      if (name === undefined) continue;
      buckets.set(name, [...(buckets.get(name) ?? []), c]);
    }
    for (const [name, members] of buckets) {
      if (members.length < 2) continue;
      const first = members[0];
      const prefix = paths.get(first.id)!.slice(0, level + 1).join('/');
      const id = `group:${first.layer}:${first.repo ?? ''}:${prefix}`;
      if (opened.has(id)) {
        if (members.length > GROUP_AT) split(members, level + 1);
        continue;
      }
      for (const m of members) into.set(m.id, id);
      sizes.set(id, members.length);
      const labels: Record<string, number> = {};
      for (const m of members) {
        for (const [k, n] of Object.entries(m.labels)) labels[k] = (labels[k] ?? 0) + n;
      }
      groups.push({
        id,
        layer: first.layer,
        label: `${name}/`,
        module: prefix,
        repo: first.repo,
        count: members.reduce((n, m) => n + m.count, 0),
        members: members.flatMap((m) => m.members),
        labels,
        table: null,
        fields: [],
        db: null,
      });
    }
  };

  for (const boxes of cells.values()) {
    if (boxes.length > GROUP_AT) split(boxes, 0);
  }
  if (into.size === 0) return { view: { ...view, nodes: visible }, sizes };

  const to = (id: string) => into.get(id) ?? id;
  const merged = new Map<string, ArchEdge>();
  for (const e of view.edges) {
    const source = to(e.source);
    const target = to(e.target);
    if (source === target) continue;
    const key = `${source}->${target}:${e.kind}`;
    const prev = merged.get(key);
    merged.set(key, prev ? { ...prev, weight: prev.weight + e.weight } : { ...e, source, target });
  }
  const index: Record<string, string> = {};
  for (const [symbol, cluster] of Object.entries(view.index)) index[symbol] = to(cluster);

  return {
    view: {
      ...view,
      nodes: [...visible.filter((c) => !into.has(c.id)), ...groups],
      edges: [...merged.values()],
      index,
    },
    sizes,
  };
}
