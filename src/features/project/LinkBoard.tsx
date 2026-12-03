/**
 * Callers around the API, curves across the gap.
 *
 * The overview is :func:`buildOverview`: the API in the middle, each
 * calling repo in a column beside it, at the grain the depth picks.
 * ``calls_http`` is stored source → target, frontend caller to
 * backend endpoint (see ``link_frontend_to_backend``). A click on a
 * function or route opens the functions on that path: what it calls,
 * what calls it across the gap, and the functions inside it.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  Controls,
  Handle,
  Position,
  ReactFlow,
  useReactFlow,
  type Edge as RFEdge,
  type Node as RFNode,
  type NodeProps,
} from 'reactflow';

import { useApi } from '../../api/client';
import type { GraphNode, NodeContract, ProjectGraph } from '../../api/types';
import { storyFlow, storyNodeTypes } from './FocusStory';
import { buildStory } from './requestStory';
import { repoColor } from './GraphSide';
import { buildOverview, CLIENT_W, GROUP_PREFIX, HUB_W, type OvHeader, type OverviewDepth } from './linkOverview';

const DEPTHS = [1, 2, 3] as const;
const OVERVIEW_TITLES: Record<OverviewDepth, string> = {
  1: 'Caller modules to backend routers',
  2: 'Caller modules to routes',
  3: 'Caller functions to routes',
};
const FOCUS_TITLES: Record<OverviewDepth, string> = {
  1: 'The route',
  2: 'The functions on that call',
  3: 'One hop further',
};

type Side = 'front' | 'back';

type NetData = {
  label: string;
  color: string;
  dim: boolean;
  fit: boolean;
  ring: boolean;
  side: Side;
  /** The agent is reading or writing this node's file right now. */
  live: boolean;
  /** Overview only: ``4 calls``, and whether a click opens a module. */
  hint?: string;
  expandable?: boolean;
};

type HeadData = OvHeader & { color: string };

const nodeTypes = { net: NetNode, hub: HubNode, head: HeadNode, ...storyNodeTypes };

export function LinkBoard({
  projectId,
  graph,
  hiddenRepos,
  active,
  pinnedId,
  repoOrder,
  onInspectNode,
  onInspectEdge,
}: {
  projectId: string;
  graph: ProjectGraph;
  hiddenRepos: Set<string>;
  active: Set<string>;
  pinnedId: string | null;
  repoOrder: string[];
  onInspectNode: (id: string) => void;
  onInspectEdge: (edge: { source: string; target: string; edgeKind: string }) => void;
}) {
  const rf = useReactFlow();
  const api = useApi();
  const [query, setQuery] = useState('');
  const [depth, setDepth] = useState<OverviewDepth>(2);
  const [overDepth, setOverDepth] = useState<OverviewDepth>(1);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [showTests, setShowTests] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const overview = useMemo(
    () => buildOverview(graph, hiddenRepos, overDepth, open, showTests),
    [graph, hiddenRepos, overDepth, open, showTests],
  );

  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (!q) return;
    const pool = graph.nodes.filter((n) => matches(n, q));
    const hit = pool.find((n) => n.kind === 'function')
      ?? pool.find((n) => n.kind === 'endpoint')
      ?? pool[0];
    if (hit) setFocusId(hit.id);
  }, [query, graph]);

  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);

  // The route the story is framed on, and its contract from the
  // server: injected dependencies, models, tables, audit breaks.
  const [contract, setContract] = useState<{ id: string; value: NodeContract | null } | null>(null);
  const injected = useMemo(
    () => new Set((contract?.value?.injected ?? []).map((d) => d.provider ?? '').filter(Boolean)),
    [contract],
  );

  // Follow the agent: frame the first touched node only when it sits
  // on a request path (has routes in its story) or the user already
  // focused a symbol. Reading a config/helper file must not replace
  // the overview with a lone non-route card.
  useEffect(() => {
    const hit = [...active].find((id) => byId.has(id));
    if (!hit) return;
    const candidate = buildStory(graph, hit, depth, hiddenRepos, injected);
    if (candidate && candidate.routes.length > 0) {
      setFocusId(hit);
    }
  }, [active, byId, graph, depth, hiddenRepos, injected]);

  // If a rescan removed the focused symbol, return to the overview instead of going blank.
  useEffect(() => {
    if (focusId && !byId.has(focusId)) setFocusId(null);
  }, [focusId, byId]);

  useEffect(() => {
    if (pinnedId) setFocusId(pinnedId);
  }, [pinnedId]);
  // ``story`` is the request around the click. Nodes outside it are
  // not drawn. Without a click the board shows the overview.
  const story = useMemo(
    () => (focusId ? buildStory(graph, focusId, depth, hiddenRepos, injected) : null),
    [focusId, depth, graph, hiddenRepos, injected],
  );
  const routeId = story?.routes[0]?.id ?? null;
  useEffect(() => {
    if (!routeId) return;
    // ``alive`` drops a late answer once another route is framed.
    let alive = true;
    api.getProjectNode(projectId, routeId)
      .then((d) => { if (alive) setContract({ id: routeId, value: d.contract }); })
      .catch(() => { if (alive) setContract({ id: routeId, value: null }); });
    return () => { alive = false; };
  }, [api, projectId, routeId]);
  const routeContract = contract && contract.id === routeId ? contract.value : null;

  const layoutKey = `${overDepth}:${overview.nodes.map((n) => n.id).join('|')}`;
  const focused = story != null;
  const hasRoute = !!routeId;

  const flow = useMemo(() => (story ? storyFlow(story, {
    contract: routeContract,
    loading: !!routeId && contract?.id !== routeId,
    repoOrder,
    active,
    picked: focusId ?? '',
  }) : null), [story, routeContract, routeId, contract, repoOrder, active, focusId]);
  const focusNodes: RFNode[] = flow?.nodes ?? [];

  const overviewNodes: RFNode[] = [
    ...overview.headers.map((h) => ({
      id: h.id, type: 'head', position: { x: h.x, y: h.y }, draggable: false, selectable: false,
      data: { ...h, color: repoColor(h.repo, repoOrder) } satisfies HeadData,
    })),
    ...overview.nodes.map((n) => ({
      id: n.id,
      type: n.role === 'hub' ? 'hub' : 'net',
      position: { x: n.x, y: n.y },
      zIndex: 2,
      data: {
        label: n.label,
        hint: n.hint,
        expandable: n.open === false,
        color: repoColor(n.repo, repoOrder),
        dim: false,
        fit: false,
        ring: false,
        side: n.side === 'right' ? 'back' : 'front',
        live: active.has(n.id) || n.members.some((m) => active.has(m)),
      } satisfies NetData,
      style: n.role === 'hub'
        ? { width: HUB_W, height: 24, padding: 0, border: 'none', background: 'transparent' }
        : { width: CLIENT_W, height: 22, padding: 0, border: 'none', background: 'transparent' },
    })),
  ];
  const rfNodes = focused ? focusNodes : overviewNodes;

  const liveIds = new Set(overview.nodes.filter((n) => n.members.some((m) => active.has(m))).map((n) => n.id));
  const overviewEdges: RFEdge[] = overview.edges.map((e) => {
    const live = liveIds.has(e.source) || liveIds.has(e.target);
    return {
      id: `${e.source}->${e.target}`,
      source: e.source,
      target: e.target,
      sourceHandle: 'across-out',
      targetHandle: e.side === 'left' ? 'l-in' : 'r-in',
      animated: live,
      data: { kind: 'calls_http' },
      style: {
        stroke: live ? '#b8a6ff' : '#e8c56b',
        // log2 keeps a 40-call line thick but not a wall.
        strokeWidth: live ? 2.6 : 1 + Math.min(4, Math.log2(e.weight)),
        opacity: live ? 1 : 0.5,
      },
    };
  });

  const focusEdges: RFEdge[] = flow?.edges ?? [];
  const rfEdges = focused ? focusEdges : overviewEdges;

  useEffect(() => {
    if (!layoutKey || focusId) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        void rf.fitView({ padding: 0.12, duration: 500, maxZoom: 1.1, minZoom: 0.75 });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [rf, layoutKey, focusId]);

  // Refit when the cards change, not on every live pulse.
  const storyKey = focusNodes.map((n) => n.id).join('|');
  useEffect(() => {
    if (!storyKey) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        void rf.fitView({ padding: 0.12, duration: 680, maxZoom: 1.2 });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [rf, storyKey, routeContract]);

  return (
    <div className="surface overflow-hidden flex flex-col" style={{ height: 'calc(100vh - 280px)', minHeight: 420 }}>
      <div className="flex items-center gap-3 px-3 h-10 border-b border-brand-border flex-shrink-0">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a route or function"
          className="input h-7 text-[12px] flex-1 min-w-0"
        />
        <div className="flex items-center gap-1 flex-shrink-0">
          {focusId && !hasRoute && (
            <span className="text-[11px] text-brand-mute">No route on this symbol</span>
          )}
          {focusId && (
            <button
              type="button"
              onClick={() => setFocusId(null)}
              className="h-6 px-2 rounded text-[11px] text-brand-mute hover:text-brand-text"
            >
              All
            </button>
          )}
          {!focusId && open.size > 0 && (
            <button
              type="button"
              onClick={() => setOpen(new Set())}
              className="h-6 px-2 rounded text-[11px] text-brand-mute hover:text-brand-text"
            >
              Fold again
            </button>
          )}
          {!focusId && overview.tests > 0 && (
            <button
              type="button"
              onClick={() => setShowTests((v) => !v)}
              title="Test functions that call routes"
              className={[
                'h-6 px-2 rounded text-[11px] mr-2 border',
                showTests ? 'border-brand-violet/60 text-brand-text' : 'border-brand-border text-brand-mute hover:text-brand-text',
              ].join(' ')}
            >
              Tests · {overview.tests}
            </button>
          )}
          <span className="text-[10px] uppercase tracking-wider text-brand-mute mr-1">Depth</span>
          {DEPTHS.map((d) => {
            const current = focusId ? depth : overDepth;
            return (
              <button
                key={d}
                type="button"
                onClick={() => {
                  if (focusId) setDepth(d);
                  else {
                    setOverDepth(d);
                    setOpen(new Set());
                  }
                }}
                title={(focusId ? FOCUS_TITLES : OVERVIEW_TITLES)[d]}
                className={[
                  'h-6 w-6 rounded text-[12px]',
                  current === d ? 'bg-brand-violet text-white' : 'text-brand-mute hover:text-brand-text',
                ].join(' ')}
              >
                {d}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex-1 min-h-0">
        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={nodeTypes}
          onNodeClick={(_event, node) => {
            if (node.type === 'head' || node.type === 'storyHead' || node.type === 'storyEmpty') return;
            if (node.type === 'storyTests') {
              const first = story?.tests[0];
              if (first) onInspectNode(first.id);
              return;
            }
            const data = node.data as NetData;
            if (node.id.startsWith(GROUP_PREFIX)) {
              // A folded row of callers opens in place; it is not a graph node to inspect.
              setOpen((prev) => new Set(prev).add(node.id));
              return;
            }
            if (!focused && data.expandable) {
              // A closed module opens one level, in place.
              setOpen((prev) => new Set(prev).add(node.id));
            } else {
              setFocusId(node.id);
            }
            onInspectNode(node.id);
          }}
          onEdgeClick={(_event, edge) => {
            const kind = (edge.data as { kind?: string } | undefined)?.kind ?? 'call';
            onInspectEdge({ source: edge.source, target: edge.target, edgeKind: kind });
            setFocusId(edge.source);
          }}
          zoomOnDoubleClick={false}
          minZoom={0.15}
          maxZoom={1.8}
          nodesDraggable={false}
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
        >
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </div>
  );
}

function NetNode({ data }: NodeProps<NetData>) {
  const [hovered, setHovered] = useState(false);
  const front = data.side === 'front';
  // The dot is the inner end of the row: right for front, left for
  // back. Across-the-gap lines leave and arrive there. Parent lines
  // use the top and bottom of that same dot, so they stay in the
  // column instead of running out through the label.
  const onDot = front
    ? { left: 'auto', right: 0, opacity: 0 }
    : { left: 0, right: 'auto', opacity: 0 };
  const across = front ? Position.Right : Position.Left;
  const dot = data.live ? '#b8a6ff' : data.color;
  const text = data.live ? 'text-brand-violet font-medium' : 'text-brand-text';
  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`flex items-center gap-2 cursor-pointer transition-all duration-200 ease-out${front ? ' justify-end' : ''}`}
      style={{ width: '100%', height: 22, scale: data.live ? '1.06' : hovered ? '1.04' : '1' }}
      title={data.label}
    >
      <Handle id="across-in" type="target" position={across} style={{ opacity: 0 }} />
      <Handle id="across-out" type="source" position={across} style={{ opacity: 0 }} />
      <Handle id="stack-in" type="target" position={Position.Top} style={onDot} />
      <Handle id="stack-out" type="source" position={Position.Bottom} style={onDot} />
      {front && <Label data={data} text={text} />}
      <span
        className={data.live ? 'rounded-full flex-shrink-0 animate-pulse' : 'rounded-full flex-shrink-0'}
        style={{
          width: data.live ? 14 : data.ring ? 12 : 10,
          height: data.live ? 14 : data.ring ? 12 : 10,
          background: data.ring && !data.live ? 'transparent' : dot,
          boxShadow: data.live ? `0 0 18px ${dot}, 0 0 6px ${dot}` : data.ring ? 'none' : `0 0 10px ${dot}`,
          border: data.ring ? `1.5px solid ${dot}` : 'none',
        }}
      />
      {!front && <Label data={data} text={text} />}
    </div>
  );
}

/** Name, then a muted call count; ``+`` marks a module that opens. */
function Label({ data, text }: { data: NetData; text: string }) {
  return (
    <span className="flex items-baseline gap-1.5 min-w-0 leading-none">
      {data.expandable && <span className="text-[10px] text-brand-mute flex-shrink-0">+</span>}
      <span className={`truncate text-[12px] ${text}`}>{data.label}</span>
      {data.hint && <span className="text-[10px] text-brand-mute flex-shrink-0">{data.hint}</span>}
    </span>
  );
}

/** A route (or router) of the API, in the middle column. Lines come
 *  in on both sides: ``l-in`` from the left callers, ``r-in`` from the
 *  right ones. */
function HubNode({ data }: NodeProps<NetData>) {
  const [hovered, setHovered] = useState(false);
  const [verb, ...rest] = data.label.split(' ');
  const hasVerb = rest.length > 0 && /^[A-Z]+$/.test(verb);
  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={[
        'flex items-center gap-2 px-2.5 rounded-md border bg-brand-panel cursor-pointer transition-all duration-200 ease-out',
        data.live ? 'border-brand-violet shadow-[0_0_16px_rgba(167,139,250,.6)]' : 'border-brand-border hover:border-brand-mute',
      ].join(' ')}
      style={{ width: HUB_W, height: 24, scale: data.live ? '1.06' : hovered ? '1.04' : '1' }}
      title={data.label}
    >
      <Handle id="l-in" type="target" position={Position.Left} style={{ opacity: 0 }} />
      <Handle id="r-in" type="target" position={Position.Right} style={{ opacity: 0 }} />
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: data.live ? '#b8a6ff' : data.color }} />
      {hasVerb && <span className="text-[9.5px] font-semibold tracking-wide text-[#e8c56b] flex-shrink-0">{verb}</span>}
      <span className="truncate font-mono text-[11px] text-brand-text">{hasVerb ? rest.join(' ') : data.label}</span>
      {data.expandable && <span className="ml-auto text-[10px] text-brand-mute flex-shrink-0">+</span>}
      {data.hint && <span className={`${data.expandable ? '' : 'ml-auto '}text-[10px] text-brand-mute flex-shrink-0`}>{data.hint}</span>}
    </div>
  );
}

/** Column and router titles: text only, never clicked. */
function HeadNode({ data }: NodeProps<HeadData>) {
  const align = data.align === 'left' ? 'text-right' : data.align === 'right' ? 'text-left' : 'text-center';
  const width = data.align === 'center' ? HUB_W : CLIENT_W;
  const column = data.id.startsWith('head:');
  return (
    <div style={{ width }} className={`pointer-events-none ${align}`}>
      <p
        className={column ? 'text-[12px] font-semibold' : 'text-[10px] uppercase tracking-[0.14em]'}
        style={{ color: column ? data.color : undefined }}
      >
        <span className={column ? '' : 'text-brand-mute'}>{data.label}</span>
      </p>
      {column && <p className="text-[10.5px] text-brand-mute">{data.hint}</p>}
    </div>
  );
}

function matches(node: GraphNode, q: string): boolean {
  return (
    node.label.toLowerCase().includes(q)
    || (node.route ?? '').toLowerCase().includes(q)
    || (node.file ?? '').toLowerCase().includes(q)
  );
}
