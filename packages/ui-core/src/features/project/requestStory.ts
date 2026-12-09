/**
 * One request, told left to right: who calls it, the route, what the
 * route runs, what that touches.
 *
 * A click can land anywhere on that path, so the story first finds
 * its route: the clicked route, the route a frontend function
 * fetches, or the routes that reach a backend function within three
 * calls. Without a route it falls back to the symbol's own callers
 * and callees. Tests and their fixtures never take a column; they
 * are counted apart, because they explain coverage, not the request.
 */
import type { GraphEdge, GraphNode, ProjectGraph } from '../../api/types';

export type StoryColumn = 'callers' | 'route' | 'runs' | 'touches';
export const STORY_COLUMNS: StoryColumn[] = ['callers', 'route', 'runs', 'touches'];

export type StoryEdgeKind = 'fetch' | 'calls' | 'injects';

export type Story = {
  /** The route(s) in the middle; empty when the symbol has none. */
  routes: GraphNode[];
  columns: Record<StoryColumn, GraphNode[]>;
  edges: { source: string; target: string; kind: StoryEdgeKind }[];
  /** Test functions that fetch the route or call the symbol. */
  tests: GraphNode[];
};

const TEST_FILE = /(^|\/)(tests?|__tests__|spec|e2e)\/|(^|\/)test_[^/]*\.py$|_test\.(py|go)$|\.(test|spec)\.[jt]sx?$|(^|\/)conftest\.py$/;

export function isTest(node: GraphNode): boolean {
  return node.label.startsWith('test_') || TEST_FILE.test(node.file ?? '');
}

const RUNNABLE = new Set(['function', 'endpoint']);

export function buildStory(
  graph: ProjectGraph,
  start: string,
  depth: 1 | 2 | 3,
  hidden: Set<string>,
  injected: Set<string>,
): Story | null {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const node = byId.get(start);
  if (!node) return null;
  const shown = (n: GraphNode | undefined): n is GraphNode => !!n && (!n.repo || !hidden.has(n.repo));
  const calls = graph.edges.filter((e) => e.kind === 'call');
  const http = graph.edges.filter((e) => e.kind === 'calls_http');
  const out = (id: string) => calls.filter((e) => e.source === id).map((e) => byId.get(e.target))
    .filter((n): n is GraphNode => shown(n) && RUNNABLE.has(n.kind) && !isTest(n));

  let routes: GraphNode[] = [];
  if (node.kind === 'endpoint') routes = [node];
  if (routes.length === 0) {
    routes = http.filter((e) => e.source === start).map((e) => byId.get(e.target)).filter(shown);
  }
  if (routes.length === 0 && !isTest(node)) {
    // Walk callers up to three hops; the first routes met frame the story.
    let wave = [start];
    const seen = new Set(wave);
    for (let hop = 0; hop < 3 && routes.length === 0; hop += 1) {
      const next: string[] = [];
      for (const e of calls) {
        if (!wave.includes(e.target) || seen.has(e.source)) continue;
        seen.add(e.source);
        const caller = byId.get(e.source);
        if (!shown(caller) || isTest(caller)) continue;
        if (caller.kind === 'endpoint') routes.push(caller);
        else next.push(e.source);
      }
      wave = next;
    }
  }
  if (routes.length === 0 && !RUNNABLE.has(node.kind)) {
    // A class or file frames the routes it holds or fetches.
    const owns = (id: string) => {
      let cur: string | null | undefined = id;
      for (let hop = 0; hop < 6 && cur; hop += 1) {
        if (cur === start) return true;
        cur = byId.get(cur)?.parent;
      }
      return false;
    };
    const ids = new Set<string>();
    for (const e of http) {
      if (owns(e.target)) ids.add(e.target);
      else if (owns(e.source)) ids.add(e.target);
    }
    routes = [...ids].map((id) => byId.get(id)).filter(shown);
  }
  routes = routes.slice(0, 3);

  const columns: Record<StoryColumn, GraphNode[]> = { callers: [], route: [], runs: [], touches: [] };
  const edges: Story['edges'] = [];
  const tests: GraphNode[] = [];
  const placed = new Set<string>();
  const put = (col: StoryColumn, n: GraphNode) => {
    if (placed.has(n.id)) return;
    placed.add(n.id);
    columns[col].push(n);
  };
  const link = (source: string, target: string, kind: StoryEdgeKind) => {
    if (!edges.some((e) => e.source === source && e.target === target)) edges.push({ source, target, kind });
  };

  // Without a route the symbol is the centre and its callers come in.
  const centre = routes.length > 0 ? routes : [node];
  centre.forEach((r) => put('route', r));
  const incoming: GraphEdge[] = routes.length > 0
    ? http.filter((e) => routes.some((r) => r.id === e.target))
    : calls.filter((e) => e.target === start);
  for (const e of incoming) {
    const caller = byId.get(e.source);
    if (!shown(caller)) continue;
    if (isTest(caller)) {
      if (!tests.some((t) => t.id === caller.id)) tests.push(caller);
      continue;
    }
    if (columns.callers.length >= 10) continue;
    put('callers', caller);
    link(caller.id, e.target, routes.length > 0 ? 'fetch' : 'calls');
  }

  if (depth >= 2) {
    for (const r of centre) {
      for (const callee of out(r.id).slice(0, 10)) {
        put('runs', callee);
        link(r.id, callee.id, injected.has(callee.label) ? 'injects' : 'calls');
      }
    }
  }
  if (depth >= 3) {
    for (const fn of columns.runs) {
      for (const callee of out(fn.id).slice(0, 3)) {
        if (columns.touches.length >= 12) break;
        if (placed.has(callee.id)) {
          link(fn.id, callee.id, 'calls');
          continue;
        }
        put('touches', callee);
        link(fn.id, callee.id, 'calls');
      }
    }
  }
  // The clicked symbol always shows, even when it sits deeper.
  if (!placed.has(node.id) && !isTest(node)) {
    put(depth >= 3 ? 'touches' : 'runs', node);
  }
  return { routes, columns, edges, tests };
}
