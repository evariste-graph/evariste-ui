/**
 * The overview of who calls which route, laid out as a hub.
 *
 * The repo that receives the calls (the API) sits in the middle;
 * every repo that calls it gets a column on the left or the right.
 * Depth picks the grain:
 *
 *   1  caller modules  ↔  backend routers
 *   2  caller modules  ↔  routes
 *   3  caller functions ↔  routes
 *
 * and a click on a module opens just that one a level deeper. Lines
 * between the same pair of boxes merge into one, thicker line.
 *
 * A caller column longer than ``MAX_ROWS`` folds: its callers gather by
 * the backend router they call most, one row per router, and a click on
 * that row opens it in place (its id joins ``open`` like a module's).
 */
import type { GraphNode, ProjectGraph } from '../../api/types';

export type OverviewDepth = 1 | 2 | 3;
export type Side = 'left' | 'right';

export type OvNode = {
  /** A real graph id: a module, an endpoint or a function. */
  id: string;
  label: string;
  hint: string;
  repo: string | null;
  role: 'client' | 'hub';
  side: Side | 'center';
  /** Graph ids this box stands for, so live activity can light it. */
  members: string[];
  /** ``null``: not a module. Else whether it is opened a level. */
  open: boolean | null;
  x: number;
  y: number;
};
export type OvEdge = { source: string; target: string; weight: number; side: Side };
export type OvHeader = { id: string; label: string; hint: string; repo: string | null; x: number; y: number; align: Side | 'center' };
export type Overview = { nodes: OvNode[]; edges: OvEdge[]; headers: OvHeader[]; tests: number };

export const HUB_W = 250;
export const CLIENT_W = 220;
const GAP = 300;
const GROUP_GAP = 26;
const MAX_ROWS = 12;
export const GROUP_PREFIX = 'group:';

const TEST_FILE = /(^|\/)(tests?|__tests__|spec)\/|(^|\/)test_[^/]*\.py$|_test\.(py|go)$|\.(test|spec)\.[jt]sx?$/;

export function isTestNode(node: GraphNode): boolean {
  return TEST_FILE.test(node.file ?? '');
}

/** ``…/src/api/families.ts`` → ``api/families``. */
function shortFile(file: string | null, fallback: string): string {
  if (!file) return fallback;
  const parts = file.replace(/\.[^./]+$/, '').split('/').filter((p) => p && p !== 'src' && p !== 'app');
  return parts.slice(-2).join('/') || fallback;
}

/** Route path without the verb, for sorting: ``GET /a/b`` → ``/a/b``. */
const pathOf = (n: GraphNode) => (n.route ?? n.label).replace(/^[A-Z]+\s+/, '');

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function buildOverview(
  graph: ProjectGraph,
  hidden: Set<string>,
  depth: OverviewDepth,
  open: Set<string>,
  showTests: boolean,
): Overview {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const moduleOf = (node: GraphNode): GraphNode => {
    let cur: GraphNode | undefined = node;
    for (let hop = 0; hop < 8 && cur && cur.kind !== 'module'; hop += 1) {
      cur = cur.parent ? byId.get(cur.parent) : undefined;
    }
    return cur ?? node;
  };
  const visible = (n: GraphNode) => !n.repo || !hidden.has(n.repo);

  // 1. The links worth drawing.
  let tests = 0;
  let links: { client: GraphNode; route: GraphNode; test: boolean }[] = [];
  for (const e of graph.edges) {
    if (e.kind !== 'calls_http') continue;
    const client = byId.get(e.source);
    const route = byId.get(e.target);
    if (!client || !route || !visible(client) || !visible(route)) continue;
    const test = isTestNode(client);
    if (test) tests += 1;
    if (test && !showTests) continue;
    links.push({ client, route, test });
  }

  // 2. A repo is a hub when it receives more calls than it makes.
  const sent = new Map<string, number>();
  const received = new Map<string, number>();
  for (const l of links) {
    sent.set(l.client.repo ?? '', (sent.get(l.client.repo ?? '') ?? 0) + 1);
    received.set(l.route.repo ?? '', (received.get(l.route.repo ?? '') ?? 0) + 1);
  }
  const hubs = new Set([...received].filter(([r, n]) => n > (sent.get(r) ?? 0)).map(([r]) => r));
  links = links.filter((l) => hubs.has(l.route.repo ?? '') && (l.test || !hubs.has(l.client.repo ?? '')));

  // 3. Caller columns: biggest repo on the left, next on the right…
  const laneOf = (l: (typeof links)[number]) => `${l.client.repo ?? ''}${l.test ? ' · tests' : ''}`;
  const laneSize = new Map<string, number>();
  for (const l of links) laneSize.set(laneOf(l), (laneSize.get(laneOf(l)) ?? 0) + 1);
  const lanes = [...laneSize].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const sideOfLane = new Map(lanes.map((k, i) => [k, (i % 2 === 0 ? 'left' : 'right') as Side]));

  // 4. Boxes and merged lines at the chosen grain.
  // ``boxes``: how many callers a folded row stands for (absent on a plain box).
  type Box = { node: GraphNode; members: Set<string>; open: boolean | null; lane: string; calls: number; boxes?: number };
  const clients = new Map<string, Box>();
  const hubsBoxes = new Map<string, Box & { router: GraphNode }>();
  const weights = new Map<string, OvEdge>();
  for (const l of links) {
    const mod = moduleOf(l.client);
    const fnGrain = depth === 3 || open.has(mod.id);
    const c = fnGrain ? l.client : mod;
    const cBox = clients.get(c.id) ?? {
      node: c, members: new Set<string>(), lane: laneOf(l), calls: 0,
      open: c.kind === 'module' ? false : depth === 3 ? null : true,
    };
    cBox.members.add(l.client.id);
    cBox.calls += 1;
    clients.set(c.id, cBox);

    const router = moduleOf(l.route);
    const routeGrain = depth >= 2 || open.has(router.id);
    const h = routeGrain ? l.route : router;
    const hBox = hubsBoxes.get(h.id) ?? {
      node: h, router, members: new Set<string>(), lane: '', calls: 0,
      open: h.kind === 'module' ? false : depth >= 2 ? null : true,
    };
    hBox.members.add(l.route.id);
    hBox.calls += 1;
    hubsBoxes.set(h.id, hBox);

    const key = `${c.id}|${h.id}`;
    const edge = weights.get(key) ?? { source: c.id, target: h.id, weight: 0, side: sideOfLane.get(laneOf(l))! };
    edge.weight += 1;
    weights.set(key, edge);
  }

  // 4b. Fold a long caller column by the router each caller calls most.
  for (const side of ['left', 'right'] as const) {
    const boxes = [...clients.values()].filter((b) => sideOfLane.get(b.lane) === side);
    if (boxes.length <= MAX_ROWS) continue;
    const routerOf = (hubId: string) => hubsBoxes.get(hubId)?.router ?? null;
    const folds = new Map<string, { router: GraphNode; boxes: Box[] }>();
    for (const b of boxes) {
      // ``{routerId: calls}`` for this caller; the largest wins.
      const toRouter = new Map<string, { router: GraphNode; n: number }>();
      for (const e of weights.values()) {
        if (e.source !== b.node.id) continue;
        const r = routerOf(e.target);
        if (!r) continue;
        const cur = toRouter.get(r.id) ?? { router: r, n: 0 };
        cur.n += e.weight;
        toRouter.set(r.id, cur);
      }
      const top = [...toRouter.values()].sort((a, c) => c.n - a.n)[0];
      if (!top) continue;
      const fold = folds.get(top.router.id) ?? { router: top.router, boxes: [] };
      fold.boxes.push(b);
      folds.set(top.router.id, fold);
    }
    for (const [routerId, fold] of folds) {
      const id = `${GROUP_PREFIX}${side}:${routerId}`;
      if (fold.boxes.length < 2 || open.has(id)) continue;
      const group: Box = {
        node: { ...fold.router, id, label: `${shortFile(fold.router.file, fold.router.label).split('/').pop()} callers` },
        members: new Set(fold.boxes.flatMap((b) => [...b.members])),
        open: false,
        lane: fold.boxes[0]!.lane,
        calls: fold.boxes.reduce((n, b) => n + b.calls, 0),
        boxes: fold.boxes.length,
      };
      const folded = new Set(fold.boxes.map((b) => b.node.id));
      for (const fid of folded) clients.delete(fid);
      clients.set(id, group);
      // The folded callers' lines now leave from the one row, merged per route.
      for (const [key, e] of [...weights]) {
        if (!folded.has(e.source)) continue;
        weights.delete(key);
        const nk = `${id}|${e.target}`;
        const merged = weights.get(nk) ?? { ...e, source: id, weight: 0 };
        merged.weight += e.weight;
        weights.set(nk, merged);
      }
    }
  }

  // 5. The hub column: routers in path order, routes sorted inside.
  const nodes: OvNode[] = [];
  const headers: OvHeader[] = [];
  const hubX = -HUB_W / 2;
  const groups = new Map<string, (Box & { router: GraphNode })[]>();
  for (const b of hubsBoxes.values()) {
    const list = groups.get(b.router.id) ?? [];
    list.push(b);
    groups.set(b.router.id, list);
  }
  const firstPath = (list: (Box & { router: GraphNode })[]) => list.map((b) => pathOf(b.node)).sort()[0] ?? '';
  const ordered = [...groups.values()]
    .map((list) => list.sort((a, b) => pathOf(a.node).localeCompare(pathOf(b.node)) || a.node.label.localeCompare(b.node.label)))
    .sort((a, b) => firstPath(a).localeCompare(firstPath(b)));
  const fine = ordered.some((list) => list.some((b) => b.node.kind !== 'module'));
  const hubRow = fine ? 30 : 40;
  const hubY = new Map<string, number>();
  let y = 0;
  for (const list of ordered) {
    const grouped = list.length > 1 || list[0].node.kind !== 'module';
    if (grouped) {
      headers.push({
        id: `router:${list[0].router.id}`, label: shortFile(list[0].router.file, list[0].router.label),
        hint: plural(list.length, 'route'), repo: list[0].router.repo, x: hubX, y, align: 'center',
      });
      y += 22;
    }
    for (const b of list) {
      hubY.set(b.node.id, y);
      nodes.push({
        id: b.node.id,
        label: b.node.kind === 'module' ? shortFile(b.node.file, b.node.label) : (b.node.route ?? b.node.label),
        hint: b.node.kind === 'module' ? plural(b.members.size, 'route') : plural(b.calls, 'call'),
        repo: b.node.repo, role: 'hub', side: 'center', members: [...b.members],
        open: b.node.kind === 'module' ? false : open.has(b.router.id) ? true : null,
        x: hubX, y,
      });
      y += hubRow;
    }
    y += grouped ? GROUP_GAP : 0;
  }

  // 6. Callers sit at the average height of the routes they call,
  //    then get pushed apart just enough not to overlap.
  for (const side of ['left', 'right'] as const) {
    const boxes = [...clients.values()].filter((b) => sideOfLane.get(b.lane) === side);
    if (boxes.length === 0) continue;
    const want = new Map<string, number>();
    for (const b of boxes) {
      let sum = 0;
      let n = 0;
      for (const e of weights.values()) {
        if (e.source !== b.node.id) continue;
        sum += (hubY.get(e.target) ?? 0) * e.weight;
        n += e.weight;
      }
      want.set(b.node.id, n ? sum / n : 0);
    }
    boxes.sort((a, b) => want.get(a.node.id)! - want.get(b.node.id)!);
    const row = boxes.some((b) => b.node.kind !== 'module' && !b.boxes) ? 26 : 34;
    const at: number[] = [];
    boxes.forEach((b, i) => {
      const wanted = want.get(b.node.id)!;
      at.push(i === 0 ? wanted : Math.max(wanted, at[i - 1] + row));
    });
    // Pushing only goes down; shift back so the column is centred on
    // what it wanted, not hanging below it.
    const drift = at.reduce((s, v, i) => s + v - want.get(boxes[i].node.id)!, 0) / at.length;
    const x = side === 'left' ? hubX - GAP - CLIENT_W : -hubX + GAP;
    boxes.forEach((b, i) => {
      nodes.push({
        id: b.node.id,
        label: b.boxes || b.node.kind !== 'module' ? b.node.label : shortFile(b.node.file, b.node.label),
        hint: b.boxes ? `${plural(b.boxes, depth === 3 ? 'function' : 'module')} · ${plural(b.calls, 'call')}`
          : plural(b.calls, 'call'),
        repo: b.node.repo, role: 'client', side, members: [...b.members],
        open: b.boxes ? false : b.node.kind === 'module' ? false : depth < 3 ? true : null,
        x, y: at[i] - drift,
      });
    });
  }

  // 7. Column titles above everything.
  const top = Math.min(0, ...nodes.map((n) => n.y)) - 64;
  const hubRepos = [...hubs];
  headers.push({
    id: 'head:hub', label: hubRepos.map((r) => r.split('/').pop()).join(' + ') || 'API',
    hint: plural(hubsBoxes.size, fine ? 'route' : 'router'), repo: hubRepos[0] ?? null,
    x: hubX, y: top, align: 'center',
  });
  for (const side of ['left', 'right'] as const) {
    const names = lanes.filter((k) => sideOfLane.get(k) === side);
    if (names.length === 0) continue;
    const calls = names.reduce((s, k) => s + (laneSize.get(k) ?? 0), 0);
    headers.push({
      id: `head:${side}`, label: names.map((k) => k.split('/').pop()).join(' + '),
      hint: plural(calls, 'call'), repo: names[0].replace(/ · tests$/, '') || null,
      x: side === 'left' ? hubX - GAP - CLIENT_W : -hubX + GAP, y: top, align: side,
    });
  }

  return { nodes, edges: [...weights.values()], headers, tests };
}
