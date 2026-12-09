/**
 * ``<GraphView projectId={…} />`` — react-flow graph viz,
 * Linear-density chrome.
 *
 * Changes vs. earlier revision:
 *   - Stats + repo legend moved into a single inline strip ABOVE
 *     the canvas. No sidebar cards.
 *   - Inspector slides in from the right as an overlay only when a
 *     node is clicked. By default the canvas gets the full width.
 *   - Canvas height is ``calc(100vh - 280px)`` so it uses whatever
 *     real-estate the viewport gives us.
 */
import {
  Controls,
  type Edge as RFEdge,
  type Node as RFNode,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GitBranch, Network, RefreshCw, Plug, X } from 'lucide-react';

import {
  useApi,
  type GraphEdge,
  type GraphNode,
  type ProjectGraph,
  type RescanRepoRow,
} from '../../api/client';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Pill } from '../../ui/Pill';
import { StatStrip } from '../../ui/StatStrip';
import { useProjectActivity } from './useProjectActivity';
import { LinkBoard } from './LinkBoard';
import { GraphSide, repoColor, type Detail } from './GraphSide';

// Repo colors live in GraphSide so the chips, the dots, and the
// symbol panel share one palette.

// ─── What the canvas is allowed to draw ─────────────────────────
// A full project (the example scan is ~1,600 nodes) laid out as one
// column is a wall. Small graphs can show every node. Larger ones
// open on the repos, and a click replaces the picture with that
// node's own children — never the rest of the project.
const SHOW_ALL_UNDER = 40;
const LAYER_CAP = 20;
const COL_WIDTH = 280;
const ROW_HEIGHT = 72;

type Lens =
  | { kind: 'overview' }
  | { kind: 'repo'; repo: string }
  | { kind: 'node'; id: string };

type LensNode = GraphNode & { synthetic?: boolean; hint?: string };

function kindPriority(k: GraphNode['kind']): number {
  const order: Record<GraphNode['kind'], number> = {
    module: 0, class: 1, function: 2, endpoint: 3, global: 4,
  };
  return order[k];
}

function childrenByParent(nodes: GraphNode[]): Map<string, GraphNode[]> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const buckets = new Map<string, GraphNode[]>();
  for (const n of nodes) {
    if (!n.parent || !byId.has(n.parent) || n.parent === n.id) continue;
    const list = buckets.get(n.parent);
    if (list) list.push(n);
    else buckets.set(n.parent, [n]);
  }
  return buckets;
}

function rankNodes(list: GraphNode[], kids: Map<string, GraphNode[]>): GraphNode[] {
  return [...list].sort((a, b) => {
    const byChildren = (kids.get(b.id)?.length ?? 0) - (kids.get(a.id)?.length ?? 0);
    if (byChildren !== 0) return byChildren;
    const byKind = kindPriority(a.kind) - kindPriority(b.kind);
    if (byKind !== 0) return byKind;
    return a.label.localeCompare(b.label);
  });
}

function capLayer(
  list: GraphNode[],
  kids: Map<string, GraphNode[]>,
): { nodes: GraphNode[]; hidden: number } {
  const ranked = rankNodes(list, kids);
  if (ranked.length <= LAYER_CAP) return { nodes: ranked, hidden: 0 };
  return { nodes: ranked.slice(0, LAYER_CAP), hidden: ranked.length - LAYER_CAP };
}

function neighborsOf(
  id: string,
  edges: GraphEdge[],
  byId: Map<string, GraphNode>,
): GraphNode[] {
  const ids = new Set<string>();
  for (const e of edges) {
    if (e.kind === 'contains') continue;
    if (e.source === id) ids.add(e.target);
    else if (e.target === id) ids.add(e.source);
  }
  ids.delete(id);
  const out: GraphNode[] = [];
  for (const nid of ids) {
    const node = byId.get(nid);
    if (node) out.push(node);
  }
  return out;
}

type Slice = {
  nodes: LensNode[];
  hidden: number;
  noun: string;
  mode: 'bridge' | 'grid';
  linkCount: number;
};

const LINK_CAP = 40;
const BRIDGE_GAP = 460;

function httpEdges(graph: ProjectGraph): GraphEdge[] {
  const ids = new Set(graph.nodes.map((n) => n.id));
  return graph.edges.filter(
    (e) => e.kind === 'calls_http' && ids.has(e.source) && ids.has(e.target),
  );
}

function bridgeSlice(graph: ProjectGraph): Slice | null {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const links = httpEdges(graph).sort((a, b) => {
    const ra = byId.get(a.target)?.route ?? '';
    const rb = byId.get(b.target)?.route ?? '';
    return ra.localeCompare(rb);
  });
  if (links.length === 0) return null;
  const shown = links.slice(0, LINK_CAP);
  const ids = new Set<string>();
  for (const e of shown) {
    ids.add(e.source);
    ids.add(e.target);
  }
  const nodes: LensNode[] = [];
  for (const id of ids) {
    const node = byId.get(id);
    if (node) nodes.push(node);
  }
  return {
    nodes,
    hidden: links.length - shown.length,
    noun: 'links',
    mode: 'bridge',
    linkCount: shown.length,
  };
}

function gridSlice(nodes: GraphNode[], hidden: number, noun: string): Slice {
  return { nodes, hidden, noun, mode: 'grid', linkCount: 0 };
}

function visibleSlice(graph: ProjectGraph, lens: Lens): Slice {
  const kids = childrenByParent(graph.nodes);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  if (lens.kind === 'overview') {
    const links = bridgeSlice(graph);
    if (links) return links;
    if (graph.nodes.length <= SHOW_ALL_UNDER) {
      return gridSlice(rankNodes(graph.nodes, kids), 0, 'symbols');
    }
    const modules = graph.nodes.filter((n) => n.kind === 'module');
    const layer = capLayer(modules.length > 0 ? modules : graph.nodes, kids);
    return gridSlice(layer.nodes, layer.hidden, 'modules');
  }
  if (lens.kind === 'repo') {
    const touching = httpEdges(graph).filter((e) => {
      const source = byId.get(e.source);
      const target = byId.get(e.target);
      return source?.repo === lens.repo || target?.repo === lens.repo;
    });
    if (touching.length > 0) {
      const ids = new Set<string>();
      for (const e of touching.slice(0, LINK_CAP)) {
        ids.add(e.source);
        ids.add(e.target);
      }
      const nodes: LensNode[] = [];
      for (const id of ids) {
        const node = byId.get(id);
        if (node) nodes.push(node);
      }
      return {
        nodes,
        hidden: Math.max(0, touching.length - LINK_CAP),
        noun: 'links',
        mode: 'bridge',
        linkCount: Math.min(touching.length, LINK_CAP),
      };
    }
    const modules = graph.nodes.filter(
      (n) => n.kind === 'module' && n.repo === lens.repo,
    );
    const layer = capLayer(modules, kids);
    return gridSlice(layer.nodes, layer.hidden, 'modules');
  }
  const self = byId.get(lens.id);
  if (!self) return gridSlice([], 0, 'symbols');
  const children = kids.get(self.id) ?? [];
  const around = children.length > 0
    ? children
    : neighborsOf(self.id, graph.edges, byId);
  // A clicked symbol keeps the route on the other side of the
  // wire, so the yellow link stays in the frame.
  const linked = httpEdges(graph).flatMap((e) => {
    if (e.source === self.id) return [e.target];
    if (e.target === self.id) return [e.source];
    return [];
  });
  const extras = linked
    .map((id) => byId.get(id))
    .filter((n): n is GraphNode => n != null && n.id !== self.id);
  const layer = capLayer(around, kids);
  const merged = [self, ...extras, ...layer.nodes.filter((n) => n.id !== self.id && !linked.includes(n.id))];
  const seen = new Set<string>();
  const nodes = merged.filter((n) => {
    if (seen.has(n.id)) return false;
    seen.add(n.id);
    return true;
  });
  const hasLink = extras.length > 0;
  return {
    nodes,
    hidden: layer.hidden,
    noun: hasLink ? 'links' : (children.length > 0 ? 'inside' : 'linked'),
    mode: hasLink ? 'bridge' : 'grid',
    linkCount: extras.length,
  };
}

function layoutNodes(
  nodes: LensNode[],
  edges: GraphEdge[],
  repoOrder: string[],
  mode: Slice['mode'],
): RFNode[] {
  if (mode === 'bridge') return layoutBridge(nodes, edges, repoOrder);
  // One column per repo, in repo order, each kept in the slice's rank
  // order: the same left-to-right reading as the bridge view.
  const columns = new Map<string, LensNode[]>();
  for (const n of nodes) {
    const key = n.repo ?? '';
    const col = columns.get(key);
    if (col) col.push(n);
    else columns.set(key, [n]);
  }
  const keys = [...columns.keys()].sort((a, b) => {
    const ia = repoOrder.indexOf(a);
    const ib = repoOrder.indexOf(b);
    return (ia < 0 ? Infinity : ia) - (ib < 0 ? Infinity : ib);
  });
  return keys.flatMap((key, c) => (columns.get(key) ?? []).map((n, row) =>
    nodeCard(n, repoOrder, { x: c * (COL_WIDTH + 120), y: row * ROW_HEIGHT }),
  ));
}

function layoutBridge(nodes: LensNode[], edges: GraphEdge[], repoOrder: string[]): RFNode[] {
  const shown = new Set(nodes.map((n) => n.id));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const http = edges
    .filter((e) => e.kind === 'calls_http' && shown.has(e.source) && shown.has(e.target))
    .sort((a, b) => {
      const ra = byId.get(a.target)?.route ?? '';
      const rb = byId.get(b.target)?.route ?? '';
      return ra.localeCompare(rb);
    });
  const rowOf = new Map<string, number>();
  let next = 0;
  for (const e of http) {
    if (!rowOf.has(e.source)) rowOf.set(e.source, next++);
    if (!rowOf.has(e.target)) rowOf.set(e.target, rowOf.get(e.source) ?? next++);
  }
  const sources = new Set(http.map((e) => e.source));
  let extra = next;
  return nodes.map((n) => {
    const row = rowOf.get(n.id) ?? extra++;
    const onRight = !sources.has(n.id) && rowOf.has(n.id);
    return nodeCard(n, repoOrder, {
      x: onRight ? BRIDGE_GAP : 0,
      y: row * ROW_HEIGHT,
    });
  });
}

/** A lit node grows this much, eased in and out. */
const LIT_SCALE = '1.06';
const LIT_TRANSITION = 'scale 220ms cubic-bezier(.2,.8,.2,1), box-shadow 300ms ease, border-color 300ms ease';

function nodeCard(
  n: LensNode,
  repoOrder: string[],
  position: { x: number; y: number },
): RFNode {
  const color = repoColor(n.repo, repoOrder);
  return {
    id: n.id,
    position,
    data: { ...n, color },
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    style: {
      background: '#0f1012',
      border: `1px solid #272741`,
      borderLeft: `3px solid ${color}`,
      borderRadius: 6,
      padding: '6px 10px',
      color: '#f7f8f8',
      fontSize: 11,
      width: COL_WIDTH - 36,
      boxShadow: 'none',
      // React Flow places the node with ``transform: translate(x, y)``.
      // ``scale`` multiplies that too, so the origin sits on the card's
      // own centre in pane coordinates to keep it from drifting.
      transformOrigin: `${position.x + (COL_WIDTH - 36) / 2}px ${position.y + 18}px`,
      transition: LIT_TRANSITION,
    },
  };
}
function layoutEdges(edges: GraphEdge[], routeOf: Map<string, string | null>): RFEdge[] {
  return edges.map((e, i) => ({
    id: `${e.source}--${e.target}--${i}`,
    source: e.source,
    target: e.target,
    type: 'smoothstep',
    animated: e.kind === 'calls_http',
    style: _edgeStyle(e),
    label: e.kind === 'calls_http' ? (routeOf.get(e.target) ?? 'calls') : undefined,
    labelStyle: { fontSize: 11, fill: '#fbbf24', fontWeight: 700 },
    labelBgStyle: { fill: '#0f1012' },
    labelBgPadding: [4, 2] as [number, number],
    labelBgBorderRadius: 3,
  }));
}
function _edgeStyle(e: GraphEdge): React.CSSProperties {
  switch (e.kind) {
    case 'calls_http':
      return { stroke: '#fbbf24', strokeWidth: 2.5 };
    case 'call':
      return { stroke: '#8b7cff', strokeWidth: 1.1, opacity: 0.6 };
    case 'reads':
    case 'writes':
      return { stroke: '#60a5fa', strokeWidth: 1, opacity: 0.5 };
    case 'contains':
    default:
      return { stroke: '#272741', strokeWidth: 0.8 };
  }
}

// ─── Component ───────────────────────────────────────────────────
export function GraphView({ projectId }: { projectId: string }) {
  return (
    <ReactFlowProvider>
      <GraphViewInner projectId={projectId} />
    </ReactFlowProvider>
  );
}

function GraphViewInner({ projectId }: { projectId: string }) {
  const api = useApi();
  const [graph, setGraph] = useState<ProjectGraph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // ``overview`` is the entry picture (repos, or every node when
  // the project is small). A click pushes ``repo`` or ``node`` and
  // the canvas drops everything outside that layer.
  const [lens, setLens] = useState<Lens>({ kind: 'overview' });
  // Repos turned off from the chips above the graph. A ``Set`` is
  // copied on each toggle because React only re-renders when the
  // state value is a new object.
  const [hiddenRepos, setHiddenRepos] = useState<Set<string>>(() => new Set());
  const [detail, setDetail] = useState<Detail | null>(null);
  // Rescan state: ``busy`` guards the button while a clone +
  // scan is in flight (2–5s per small repo on the current
  // synchronous path). ``rows`` is the per-repo diagnostics the
  // backend returns — rendered as a small table under the stats
  // strip so the user can see which repo failed and why.
  const [rescanBusy, setRescanBusy] = useState(false);
  const [rescanRows, setRescanRows] = useState<RescanRepoRow[] | null>(null);
  // Socket from the ask turn. ``active`` is the node ids in the
  // file the Fly checkout is reading or writing right now.
  const { active, focus } = useProjectActivity(projectId);
  const rf = useReactFlow();

  // ``useCallback`` keeps the identity stable across re-renders —
  // matters because we pass this down to the empty-state button
  // and we don't want a new function on every render pulse.
  const loadGraph = useCallback(async () => {
    try {
      const g = await api.getProjectGraph(projectId);
      setGraph((prev) => (g.nodes.length === 0 && prev && prev.nodes.length > 0 ? prev : g));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, projectId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadGraph();
      if (cancelled) return;
    })();
    return () => { cancelled = true; };
  }, [loadGraph]);

  useEffect(() => {
    setLens({ kind: 'overview' });
    setSelected(null);
  }, [projectId]);

  useEffect(() => {
    if (focus?.type === 'graph' || focus?.type === 'done') {
      void loadGraph();
    }
  }, [focus, loadGraph]);

  // The socket names the file the agent is in. Jump the lens there
  // so the glow is the thing on screen, not a node buried in a
  // layer we have not opened.
  useEffect(() => {
    if (!graph) return;
    const id = [...active][0];
    if (!id) return;
    if (!graph.nodes.some((n) => n.id === id)) return;
    setLens({ kind: 'node', id });
  }, [active, graph]);

  // If a rescan removed the symbol the lens was pointed at, fall back to overview.
  useEffect(() => {
    if (!graph) return;
    if (lens.kind === 'node' && !graph.nodes.some((n) => n.id === lens.id)) {
      setLens({ kind: 'overview' });
      setSelected(null);
    } else if (lens.kind === 'repo' && !graph.nodes.some((n) => n.repo === lens.repo)) {
      setLens({ kind: 'overview' });
      setSelected(null);
    }
  }, [graph, lens]);

  const handleRescan = useCallback(async () => {
    setRescanBusy(true);
    setError(null);
    try {
      const resp = await api.rescanProject(projectId);
      setRescanRows(resp.per_repo);
      // Re-fetch the graph so the viz picks up the new snapshot.
      // We don't just stuff ``resp`` into ``setGraph`` because the
      // rescan response is per-repo diagnostics, not the sliced
      // ``ProjectGraph`` shape the viz consumes.
      await loadGraph();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRescanBusy(false);
    }
  }, [api, projectId, loadGraph]);

  const slice = useMemo(
    () => (graph ? visibleSlice(graph, lens) : null),
    [graph, lens],
  );
  const visibleKey = slice?.nodes.map((n) => n.id).join('|') ?? '';

  const { rfNodes, rfEdges, repoOrder } = useMemo(() => {
    if (!graph || !slice) return { rfNodes: [], rfEdges: [], repoOrder: [] };
    const order = [...new Set(graph.nodes.map((n) => n.repo).filter((r): r is string => !!r))].sort();
    const laid = layoutNodes(slice.nodes, graph.edges, order, slice.mode);
    const shown = new Set(laid.map((n) => n.id));
    const routeOf = new Map(graph.nodes.map((n) => [n.id, n.route]));
    const visibleEdges = graph.edges.filter((e) => {
      if (!shown.has(e.source) || !shown.has(e.target)) return false;
      // The bridge picture is the front-to-back calls. Containment
      // edges inside a file would paint over those lines.
      if (slice.mode === 'bridge') return e.kind === 'calls_http';
      return true;
    });
    return {
      rfNodes: laid.map((n) => {
        const node = {
          ...n,
          data: {
            ...n.data,
            label: _nodeLabel(n.data as LensNode & { color: string }),
          },
        };
        if (!active.has(n.id) && hoveredId !== n.id) return node;
        return {
          ...node,
          style: {
            ...node.style,
            ...(active.has(n.id) ? {
              border: '1px solid #b8a6ff',
              boxShadow: '0 0 18px #8b7cffcc',
            } : {}),
            scale: active.has(n.id) ? LIT_SCALE : '1.04',
            zIndex: 10,
          },
        };
      }),
      rfEdges: layoutEdges(visibleEdges, routeOf).map((e) => {
        if (!active.has(e.source) && !active.has(e.target)) return e;
        return {
          ...e,
          animated: true,
          style: { ...e.style, stroke: '#b8a6ff', strokeWidth: 2, opacity: 1 },
        };
      }),
      repoOrder: order,
    };
  }, [graph, slice, active, hoveredId]);

  // The board is drawn from front → back pairs only. A graph with
  // endpoints but no pair (backend-only repo, or a frontend that
  // calls nothing we can match) gets the module grid instead of an
  // empty canvas.
  const showBoard = !!graph && graph.edges.some((e) => e.kind === 'calls_http');

  // The network board owns the camera. This effect is only for the
  // fallback canvas, which has no API edges to draw.
  useEffect(() => {
    if (showBoard || !visibleKey) return;
    const ids = visibleKey.split('|').map((id) => ({ id }));
    const bridge = slice?.mode === 'bridge' && ids.length > 6;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        // A tall bridge stays at zoom 1 so each call is a readable
        // row you scroll, instead of shrinking into a strip of bars.
        // A click that leaves a handful of nodes still frames them.
        if (bridge) {
          void rf.setViewport({ x: 36, y: 20, zoom: 1 }, { duration: 380 });
          return;
        }
        void rf.fitView({
          padding: 0.35,
          duration: 420,
          maxZoom: 1.35,
          nodes: ids,
        });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [rf, visibleKey, slice, showBoard]);

  if (!graph) return <p className="text-[12px] text-brand-mute">Loading graph…</p>;
  // "No snapshot" state: previously told the user to run
  // ``evariste view .`` locally. The server-side rescan endpoint
  // now does that work for us — one button, no CLI, no scan upload.
  if (graph.version === null) {
    const hasRepos = graph.repos.length > 0;
    return (
      <div className="space-y-4">
        {error && <p className="text-[13px] text-brand-danger">{error}</p>}
        {hasRepos ? (
          <EmptyState
            icon={<Network size={16} />}
            title="Graph not scanned yet"
            description={
              <>
                Évariste will clone <strong>{graph.repos.length}</strong>{' '}
                connected {graph.repos.length === 1 ? 'repo' : 'repos'}{' '}
                and build the graph server-side — no CLI needed.
              </>
            }
            actions={
              <Button
                variant="primary"
                size="sm"
                icon={<RefreshCw size={13} />}
                onClick={handleRescan}
                loading={rescanBusy}
              >
                Scan now
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<Plug size={16} />}
            title="Connect a repo first"
            description="Pull in a GitHub or Bitbucket repo and we'll scan it automatically."
            actions={
              <Link to={{ search: '?connect=1' }}>
                <Button variant="primary" size="sm" icon={<Plug size={13} />}>
                  Connect repo
                </Button>
              </Link>
            }
          />
        )}
        {rescanRows && rescanRows.length > 0 && (
          <RescanRows rows={rescanRows} />
        )}
      </div>
    );
  }
  if (rfNodes.length === 0 && !showBoard) {
    return (
      <EmptyState
        icon={<GitBranch size={16} />}
        title="No matching nodes"
        description="This project's attached repos aren't in the latest scan."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={13} />}
            onClick={handleRescan}
            loading={rescanBusy}
          >
            Rescan
          </Button>
        }
      />
    );
  }

  return (
    <div>
      {error && <p className="mb-2 text-[12px] text-brand-danger">{error}</p>}
      {/* ── Inline stats + legend + rescan ─────────────────── */}
      <div className="flex items-center justify-between gap-6 pb-3 mb-3 border-b border-brand-border">
        <StatStrip
          stats={[
            {
              label: 'Nodes',
              value: graph.nodes.length,
              active: detail?.kind === 'nodes',
              onClick: () => setDetail({ kind: 'nodes' }),
            },
            {
              label: 'Edges',
              value: graph.edges.length,
              active: detail?.kind === 'edges',
              onClick: () => setDetail({ kind: 'edges' }),
            },
            {
              label: 'Endpoints',
              value: graph.endpoint_count,
              active: detail?.kind === 'endpoints',
              onClick: () => setDetail({ kind: 'endpoints' }),
            },
            {
              label: 'Cross-repo',
              value: graph.cross_repo_edge_count,
              tone: graph.cross_repo_edge_count > 0 ? 'warning' : 'default',
              active: detail?.kind === 'cross',
              onClick: () => setDetail({ kind: 'cross' }),
            },
            {
              label: 'Bookmarks',
              value: Object.values(graph.bookmark_counts ?? {}).reduce(
                (sum, n) => sum + n,
                0,
              ),
            },
            {
              label: 'Verified',
              value: graph.verified_count ?? 0,
              tone: (graph.verified_count ?? 0) > 0 ? 'success' : 'default',
            },
          ]}
        />
        <div className="flex items-center gap-3 text-[11px]">
          {repoOrder.map((r) => {
            const off = hiddenRepos.has(r);
            return (
              <button
                key={r}
                type="button"
                aria-pressed={!off}
                onClick={() => {
                  setHiddenRepos((prev) => {
                    const next = new Set(prev);
                    if (next.has(r)) next.delete(r);
                    else next.add(r);
                    return next;
                  });
                }}
                className={[
                  'inline-flex items-center gap-1.5 rounded px-1.5 h-6',
                  off ? 'opacity-35' : 'hover:bg-brand-panel-raised',
                ].join(' ')}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    background: repoColor(r, repoOrder),
                    boxShadow: off ? 'none' : `0 0 6px ${repoColor(r, repoOrder)}99`,
                  }}
                />
                <span className="font-mono text-brand-mute truncate max-w-[12ch]">{r}</span>
              </button>
            );
          })}
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw size={11} />}
            onClick={handleRescan}
            loading={rescanBusy}
          >
            Rescan
          </Button>
        </div>
      </div>
      {focus && focus.type !== 'done' && (
        <p className="mb-2 font-mono text-[11px] text-brand-violet">
          {focus.type === 'edit' ? 'Editing' : 'Reading'} {focus.path}
        </p>
      )}
      {focus && focus.type === 'done' && focus.node_ids.length > 0 && (
        <p className="mb-2 font-mono text-[11px] text-brand-violet">
          Landed {focus.node_ids.length} {focus.node_ids.length === 1 ? 'node' : 'nodes'}
        </p>
      )}
      {rescanRows && rescanRows.length > 0 && (
        <RescanRows rows={rescanRows} />
      )}

      {showBoard ? (
        <div className="flex gap-3">
          <div className="flex-1 min-w-0">
            <LinkBoard
              projectId={projectId}
              graph={graph}
              hiddenRepos={hiddenRepos}
              active={active}
              repoOrder={repoOrder}
              pinnedId={detail?.kind === 'node' ? detail.id : detail?.kind === 'edge' ? detail.source : null}
              onInspectNode={(id) => setDetail({ kind: 'node', id })}
              onInspectEdge={(edge) => setDetail({
                kind: 'edge',
                source: edge.source,
                target: edge.target,
                edgeKind: edge.edgeKind,
              })}
            />
          </div>
          {detail && (
            <GraphSide
              projectId={projectId}
              graph={graph}
              detail={detail}
              repoOrder={repoOrder}
              onClose={() => setDetail(null)}
              onPickNode={(id) => setDetail({ kind: 'node', id })}
              onPickEdge={(edge) => setDetail({
                kind: 'edge',
                source: edge.source,
                target: edge.target,
                edgeKind: edge.edgeKind,
              })}
            />
          )}
        </div>
      ) : (
      <>
      {slice && (
        <div className="flex items-center gap-1.5 mb-2 text-[12px] min-w-0">
          {crumbTrail(graph, lens).map((crumb, i, all) => {
            const last = i === all.length - 1;
            return (
              <span key={crumb.key} className="inline-flex items-center gap-1.5 min-w-0">
                {i > 0 && <span className="text-brand-mute">/</span>}
                {last ? (
                  <span className="text-brand-text truncate">{crumb.label}</span>
                ) : (
                  <button
                    type="button"
                    className="text-brand-violet hover:underline truncate"
                    onClick={() => {
                      setLens(crumb.lens);
                      setSelected(null);
                    }}
                  >
                    {crumb.label}
                  </button>
                )}
              </span>
            );
          })}
          <span className="ml-auto text-[11px] text-brand-mute flex-shrink-0">
            {slice.mode === 'bridge'
              ? `${slice.linkCount} front → back ${slice.linkCount === 1 ? 'link' : 'links'}${slice.hidden > 0 ? ` · ${slice.hidden} more` : ''}`
              : slice.hidden > 0
                ? `${slice.nodes.length} of ${slice.nodes.length + slice.hidden} ${slice.noun}`
                : `${slice.nodes.length} ${slice.noun}`}
            {' · click to zoom'}
          </span>
        </div>
      )}

      <div className="surface overflow-hidden relative">
        <div className="ev-rf" style={{ height: 'calc(100vh - 300px)', minHeight: 420 }}>
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            minZoom={0.4}
            maxZoom={1.75}
            onNodeMouseEnter={(_e, node) => setHoveredId(node.id)}
            onNodeMouseLeave={() => setHoveredId(null)}
            onNodeClick={(_e, node) => {
              const data = node.data as LensNode;
              if (data.synthetic && data.repo) {
                setLens({ kind: 'repo', repo: data.repo });
                setSelected(null);
                return;
              }
              setSelected(data);
              setLens({ kind: 'node', id: data.id });
            }}
            proOptions={{ hideAttribution: true }}
          >
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        {selected && (
          <div
            className="
              absolute top-3 right-3 w-72 panel rounded-md p-3 space-y-2
              shadow-elev-2 animate-fade-up
            "
          >
            <div className="flex items-center justify-between">
              <h3 className="section-head">Node</h3>
              <button
                onClick={() => setSelected(null)}
                className="text-brand-mute hover:text-brand-text"
              >
                <X size={12} />
              </button>
            </div>
            <p className="font-mono text-[11px] text-brand-text break-all">
              {selected.id}
            </p>
            <div className="flex items-center gap-1.5 flex-wrap">
              <Pill variant="accent">{selected.kind}</Pill>
              {selected.repo && (
                <Pill>
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ background: repoColor(selected.repo, repoOrder) }}
                  />
                  {selected.repo}
                </Pill>
              )}
              {(selected.labels ?? []).map((tag) => (
                <Pill
                  key={tag}
                  variant={tag === 'verified' ? 'success' : 'neutral'}
                >
                  {tag}
                </Pill>
              ))}
            </div>
            {selected.route && (
              <code className="block text-[10px] font-mono bg-brand-ink-raised rounded px-1.5 py-1 border border-brand-border text-brand-warning break-all">
                {selected.route}
              </code>
            )}
            {selected.file && (
              <p className="text-[10px] text-brand-mute font-mono break-all">
                {selected.file}
                {selected.line ? `:${selected.line}` : ''}
              </p>
            )}
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
}

function _nodeLabel(d: LensNode & { color: string }): React.ReactNode {
  return (
    <div className="space-y-0">
      <div className="flex items-center gap-1.5">
        <span className="text-[9px] uppercase tracking-wider text-brand-mute">
          {d.synthetic ? 'repo' : d.kind}
        </span>
        <span className="font-medium text-brand-text truncate">{d.label}</span>
      </div>
      {d.hint && (
        <div className="text-[9px] text-brand-mute truncate mt-0.5">{d.hint}</div>
      )}
      {d.route && (
        <div className="text-[9px] font-mono text-brand-warning truncate mt-0.5">
          {d.route}
        </div>
      )}
      {(d.labels ?? []).length > 0 && (
        <div className="text-[9px] text-brand-mute truncate mt-0.5">
          {(d.labels ?? []).join(' · ')}
        </div>
      )}
    </div>
  );
}

function crumbTrail(
  graph: ProjectGraph,
  lens: Lens,
): { key: string; label: string; lens: Lens }[] {
  const overview: { key: string; label: string; lens: Lens } = {
    key: 'overview',
    label: 'Links',
    lens: { kind: 'overview' },
  };
  if (lens.kind === 'overview') return [overview];
  if (lens.kind === 'repo') {
    return [overview, { key: lens.repo, label: lens.repo, lens }];
  }
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const node = byId.get(lens.id);
  if (!node) return [overview];
  const trail: { key: string; label: string; lens: Lens }[] = [overview];
  if (node.repo) {
    trail.push({
      key: `repo:${node.repo}`,
      label: node.repo,
      lens: { kind: 'repo', repo: node.repo },
    });
  }
  const parents: GraphNode[] = [];
  let parentId = node.parent;
  while (parentId && parents.length < 3) {
    const parent = byId.get(parentId);
    if (!parent) break;
    parents.push(parent);
    parentId = parent.parent;
  }
  parents.reverse();
  for (const parent of parents) {
    trail.push({ key: parent.id, label: parent.label, lens: { kind: 'node', id: parent.id } });
  }
  trail.push({ key: node.id, label: node.label, lens });
  return trail;
}

/**
 * ``<RescanRows />`` — compact table showing per-repo scan status.
 *
 * Rendered after a rescan completes so the user can see exactly
 * which repo contributed how many nodes, which were skipped
 * (``provider=null``, no OAuth token), and which failed outright.
 * Three statuses map to three pill colours; messages are rendered
 * monospace because they're backend diagnostics (``git clone
 * failed: fatal: Repository not found.`` style).
 */
function RescanRows({ rows }: { rows: RescanRepoRow[] }) {
  const pillFor = (s: RescanRepoRow['status']) => {
    switch (s) {
      case 'ok':      return <Pill variant="success">ok</Pill>;
      case 'skipped': return <Pill variant="neutral">skipped</Pill>;
      case 'error':   return <Pill variant="danger">error</Pill>;
    }
  };
  return (
    <div className="surface overflow-hidden mb-3">
      <div className="px-3 h-7 flex items-center text-[11px] text-brand-mute uppercase tracking-wider border-b border-brand-border">
        Scan result · {rows.length} {rows.length === 1 ? 'repo' : 'repos'}
      </div>
      <ul>
        {rows.map((r) => (
          <li
            key={r.repo_id}
            className="row text-[12px]"
          >
            <span className="font-mono text-brand-text truncate flex-shrink-0 min-w-[12ch] max-w-[28ch]">
              {r.repo_name}
            </span>
            {pillFor(r.status)}
            <span className="text-brand-mute truncate flex-1">{r.message}</span>
            {r.status === 'ok' && (
              <span className="font-mono text-[11px] text-brand-mute flex-shrink-0">
                +{r.nodes_added}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
