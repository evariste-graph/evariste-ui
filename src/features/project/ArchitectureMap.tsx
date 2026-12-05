/**
 * The project as an architecture. Each repo is a frame with its own
 * layer columns (Interface, Client, API, Services, Integrations, Data);
 * frontends stack on the left, backends on the right, databases last,
 * so HTTP calls cross the gap between them and repos never mix. Edges
 * are merged per cluster pair and weighted. Flow and Matrix are two
 * other shapes of the same data.
 *
 * While an agent works, the clusters it reads or edits light up, and
 * the clusters that depend on them glow softer: that is what the
 * change implies upstream.
 */
import {
  BaseEdge,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  getSmoothStepPath,
  useReactFlow,
  type Edge as RFEdge,
  type EdgeProps,
  type Node as RFNode,
  type NodeProps,
  type ReactFlowInstance,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Braces, Database, Folder, GitBranch, KeyRound, Layers, Link2, RefreshCw, Table2, X } from 'lucide-react';

import {
  useApi,
  type ArchCluster,
  type ArchDatabase,
  type ArchField,
  type ArchLayer,
  type ArchitectureView,
} from '../../api/client';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { GraphView } from './GraphView';
import { repoColor } from './GraphSide';
import { NodeInsight } from './NodeInsight';
import { useProjectActivity, type WorkEvent } from './useProjectActivity';
import { groupView, isGroup } from './archGroups';
import { ArchFlow, type MapWork } from './ArchFlow';
import { ArchMatrix } from './ArchMatrix';
import { KnowledgeGraphView } from './KnowledgeGraphView';
import { Segmented } from '../../ui/Segmented';
import type { GitView, RepoGit } from '../../api/client';
import { BranchLanes, ViewList, chatViews } from './GitPanel';
import { branchOf, useGit } from './useGit';

const LANES: ReadonlyArray<{ id: ArchLayer; title: string; color: string }> = [
  { id: 'ui',          title: 'Interface',    color: '#60a5fa' },
  { id: 'client',      title: 'Client',       color: '#a78bfa' },
  { id: 'api',         title: 'API',          color: '#8b7cff' },
  { id: 'schema',      title: 'Schemas',      color: '#f472b6' },
  { id: 'service',     title: 'Services',     color: '#94a3b8' },
  { id: 'integration', title: 'Integrations', color: '#fbbf24' },
  { id: 'data',        title: 'Data',         color: '#2dd4bf' },
];
const LANE_COLOR = Object.fromEntries(LANES.map((l) => [l.id, l.color])) as Record<ArchLayer, string>;
const EDGE_COLOR: Record<string, string> = {
  http: '#8b7cff', call: '#3a3b42', uses: '#f472b6', read: '#2dd4bf', write: '#fbbf24', fk: '#5eead4',
};

const COL_W = 330;
const COL_GAP = 120;
const CARD_H = 96;
// The map never opens below this zoom: a big project opens at its
// top-left corner, readable, and the fit button shows the whole of it.
const READ_ZOOM = 0.9;
const FIT = { padding: 0.06, minZoom: 0.15, maxZoom: 1.1 };
const CARD_GAP = 16;
const HEAD_H = 76;
const DB_PAD = 14;
const DB_HEAD = 44;
const FRAME_PAD = 20;
const FRAME_HEAD = 52;
const LAYER_HEAD = 36;
const FRAME_GAP = 44;
// Room between frontends and backends for the HTTP edges to fan out.
const SIDE_GAP = 280;
const SIDE_TITLES = ['Frontends', 'Backends', 'Databases'];
// A repo holding any of these is drawn on the backend side.
const BACK_LAYERS = new Set<ArchLayer>(['schema', 'service', 'integration', 'data']);

type Light = 'active' | 'implied' | null;

/** What happened to a box: the agent read it, edited it, Évariste
 *  checked it or left a note on it, or the turn landed on it. */
type Mark = 'read' | 'edit' | 'verify' | 'annotate' | 'landed';
const MARK: Record<Mark, { color: string; word: string }> = {
  read:     { color: '#a78bfa', word: 'read' },
  edit:     { color: '#fbbf24', word: 'edited' },
  verify:   { color: '#22d3ee', word: 'checked' },
  annotate: { color: '#f472b6', word: 'noted' },
  landed:   { color: '#34d399', word: 'landed' },
};
/** How long a box keeps the badge of something that happened to it. */
const TRAIL_MS = 14000;
type Trace = { mark: Mark; at: number; note?: string | null };

function markOf(ev: WorkEvent): Mark {
  if (ev.type === 'done') return 'landed';
  if (ev.type === 'edit') return 'edit';
  if (ev.via === 'evariste') return ev.tool === 'annotate' ? 'annotate' : 'verify';
  return 'read';
}

type CardData = {
  cluster: ArchCluster;
  light: Light;
  dim: boolean;
  picked: boolean;
  repo: { name: string; color: string } | null;
  /** Modules folded into this box; 0 for a plain module. */
  folded: number;
  /** What is happening to the box right now, if it is lit. */
  live: Mark | null;
  /** Recent things that happened to it, newest first. */
  trail: Trace[];
  now: number;
};
type EdgeData = { step: boolean; pulse: Mark | null; reverse: boolean };
type LaneData = { title: string; color: string; sub: string };
type DbData = { db: ArchDatabase; width: number; height: number };
/** The version of a repo the map was drawn from. ``ok`` when it is the
 *  commit the checkout is on now. */
type FrameBranch = { name: string; sha: string; ok: boolean; drawing: boolean; pinned: boolean; note: string };
type FrameData = {
  repo: string; color: string; width: number; height: number; boxes: number;
  columns: { title: string; color: string; x: number }[];
  branch: FrameBranch | null;
  onBranch: (repo: string) => void;
};

/** ``owner/name`` → ``name``: the part people recognise. */
const shortRepo = (repo: string) => repo.split('/').pop() ?? repo;

function cardSubtitle(c: ArchCluster, folded: number): string {
  const n = c.count;
  if (folded) return `${folded} modules · ${n} ${n === 1 ? 'symbol' : 'symbols'}`;
  if (c.layer === 'data' && c.module === 'sql table') return `${n} ${n === 1 ? 'function uses' : 'functions use'} it`;
  if (c.layer === 'data') {
    const fks = c.fields.filter((f) => f.fk).length;
    return `${c.fields.length} columns${fks ? ` · ${fks} FK` : ''}`;
  }
  if (c.layer === 'schema') return `${n} ${n === 1 ? 'schema' : 'schemas'}`;
  return `${n} ${n === 1 ? 'symbol' : 'symbols'}`;
}

// ─── Custom react-flow nodes ────────────────────────────────────
// ``NodeProps<T>`` types ``data`` as ``T``. ``Handle`` marks where
// edges attach: target on the left, source on the right.
function ClusterCard({ data }: NodeProps<CardData>) {
  const { cluster, light, dim, picked, repo, folded, live, trail, now } = data;
  const color = LANE_COLOR[cluster.layer];
  // A box at work takes the colour of what is happening to it.
  const hue = live ? MARK[live].color : color;
  const topLabels = Object.keys(cluster.labels).slice(0, 2);
  const glow = light === 'active'
    ? `0 0 0 1.5px ${hue}, 0 0 32px ${hue}aa`
    : light === 'implied'
      ? `0 0 0 1px ${color}88, 0 0 14px ${color}44`
      : picked ? `0 0 0 1.5px ${color}` : '0 1px 2px rgba(0,0,0,.4)';
  const Icon = folded ? Folder : cluster.layer === 'data' ? Table2 : cluster.layer === 'schema' ? Braces : null;
  return (
    <div
      className={`relative rounded-xl bg-brand-panel border border-brand-border px-4 py-3 transition-all duration-500 ease-out${folded ? ' cursor-pointer' : ''}${live === 'landed' ? ' ev-landed' : ''}`}
      style={{
        width: COL_W,
        height: CARD_H,
        boxShadow: live === 'landed' ? undefined : glow,
        opacity: dim ? 0.28 : 1,
        // Lit boxes grow a little; the inner card is not positioned by
        // React Flow, so scaling it never moves the node.
        scale: light === 'active' ? '1.06' : light === 'implied' ? '1.025' : '1',
        // ``--ev-c`` is a CSS variable the effect classes read their
        // colour from; the cast is because React's style type has no
        // custom properties.
        ['--ev-c' as string]: hue,
      }}
      title={folded ? `Open ${cluster.label}` : undefined}
    >
      {folded > 0 && (
        <span className="absolute inset-0 -z-10 translate-x-1.5 translate-y-1.5 rounded-xl border border-brand-border bg-brand-panel/70" />
      )}
      {live === 'edit' && (
        <span className="absolute inset-0 rounded-xl overflow-hidden pointer-events-none">
          <span className="ev-scanlines" />
          <span className="ev-scan" />
        </span>
      )}
      {(live === 'verify' || live === 'annotate') && <span className="ev-ring" />}
      <Handle type="target" position={Position.Left} className="!opacity-0" />
      <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r" style={{ background: color }} />
      <TrailBadges trail={trail} now={now} />
      <p className="text-[19px] leading-6 font-medium text-brand-text truncate pr-2 flex items-center gap-2">
        {Icon && <Icon size={17} style={{ color }} className="flex-shrink-0" />}
        <span className="truncate">{cluster.label}</span>
      </p>
      <p className="text-[15px] text-brand-mute truncate mt-1.5 flex items-center gap-1.5">
        {repo && (
          <span className="inline-flex items-center gap-1 flex-shrink-0" title={repo.name}>
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: repo.color }} />
            <span style={{ color: repo.color }}>{shortRepo(repo.name)}</span>
            <span className="text-brand-mute/50">·</span>
          </span>
        )}
        <span className="truncate">
          {cardSubtitle(cluster, folded)}
          {topLabels.length > 0 && <span className="text-brand-mute/70"> · {topLabels.join(' · ')}</span>}
        </span>
      </p>
      <Handle type="source" position={Position.Right} className="!opacity-0" />
    </div>
  );
}

/** Badges riding on the card's top edge: what happened to it lately,
 *  fading out as the event gets older. An annotation shows its note. */
function TrailBadges({ trail, now }: { trail: Trace[]; now: number }) {
  if (trail.length === 0) return null;
  return (
    <div className="absolute -top-3 right-3 flex items-center gap-1.5 pointer-events-none">
      {trail.slice(0, 3).map((t) => {
        const age = now - t.at;
        const { color, word } = MARK[t.mark];
        return (
          <span
            key={t.mark}
            className="ev-pop inline-flex items-center gap-1 h-6 px-2 rounded-full border bg-brand-ink text-[12.5px] font-medium transition-opacity duration-1000"
            style={{ color, borderColor: `${color}88`, opacity: Math.max(0.35, 1 - age / TRAIL_MS), boxShadow: `0 0 12px ${color}55` }}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
            {t.mark === 'annotate' && t.note ? `#${t.note}` : word}
            <span className="text-brand-mute font-normal">{Math.max(1, Math.round(age / 1000))}s</span>
          </span>
        );
      })}
    </div>
  );
}

/**
 * An edge that carries what is happening on it. Reading or editing a
 * box sends particles along the edges into it (``reverse`` sends them
 * back toward the callers: the change travels upstream). A check by
 * Évariste runs one bright dash along the edge it is verifying.
 *
 * ``getBezierPath`` returns ``[d, labelX, labelY, ...]``; the
 * destructuring ``const [path] = …`` keeps only the SVG path string.
 * ``<animateMotion path=…>`` is SVG's own animation: it moves the
 * circle along that same path, forever, with no JavaScript per frame.
 */
function PulseEdge(props: EdgeProps<EdgeData>) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, data } = props;
  const geo = { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition };
  const [path] = data?.step ? getSmoothStepPath(geo) : getBezierPath(geo);
  const pulse = data?.pulse ?? null;
  if (!pulse) return <BaseEdge id={id} path={path} style={style} />;
  const color = MARK[pulse].color;
  const dots = pulse === 'edit' ? 4 : pulse === 'read' ? 2 : pulse === 'landed' ? 3 : 1;
  const dur = pulse === 'verify' || pulse === 'annotate' ? 1.1 : 1.9;
  // ``keyPoints="1;0"`` runs the motion from the path's end to its start.
  const back = data?.reverse ? { keyPoints: '1;0', keyTimes: '0;1', calcMode: 'linear' as const } : {};
  return (
    <>
      <path d={path} fill="none" stroke={color} strokeWidth={10} strokeOpacity={0.12} />
      <BaseEdge id={id} path={path} style={{ ...style, stroke: color, opacity: 0.85 }} />
      {(pulse === 'verify' || pulse === 'annotate') && (
        <path d={path} fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round" className="ev-sweep"
              style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
      )}
      {Array.from({ length: dots }, (_, i) => (
        <circle key={i} r={pulse === 'verify' ? 5 : 4} fill={color} style={{ filter: `drop-shadow(0 0 5px ${color})` }}>
          <animateMotion dur={`${dur}s`} begin={`-${(i * dur) / dots}s`} repeatCount="indefinite" path={path} {...back} />
        </circle>
      ))}
    </>
  );
}

function LaneHead({ data }: NodeProps<LaneData>) {
  return (
    <div style={{ width: COL_W * 2 }} className="pointer-events-none">
      <p className="text-[17px] uppercase tracking-[0.16em] font-semibold" style={{ color: data.color }}>
        {data.title}
      </p>
      <p className="text-[15px] text-brand-mute">{data.sub}</p>
    </div>
  );
}

/** One repo drawn as a frame around its own boxes, so repos never mix. */
function RepoFrame({ data }: NodeProps<FrameData>) {
  return (
    <div
      className="relative rounded-2xl border pointer-events-none"
      style={{ width: data.width, height: data.height, borderColor: `${data.color}55`, background: `${data.color}0a` }}
    >
      <p className="px-5 pt-3 text-[19px] font-semibold flex items-center gap-2.5" style={{ color: data.color }}>
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: data.color }} />
        {shortRepo(data.repo)}
        <span className="font-normal text-[15px] text-brand-mute">{data.boxes} boxes</span>
        {data.branch && (
          // The frame ignores the pointer so clicks reach the cards; this
          // chip takes it back. ``nodrag`` keeps React Flow from panning.
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); data.onBranch(data.repo); }}
            title={data.branch.note}
            className="nodrag pointer-events-auto ml-1 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border font-mono font-normal text-[13.5px] transition-colors hover:bg-white/5"
            style={{
              color: data.branch.ok ? '#d1fae5' : '#fde68a',
              borderColor: data.branch.ok ? '#34d39955' : '#fbbf2477',
            }}
          >
            <GitBranch size={13} />
            {data.branch.name}
            {data.branch.sha && <span className="text-brand-mute">@ {data.branch.sha.slice(0, 7)}</span>}
            {data.branch.pinned && <span className="font-sans text-sky-300">· own branch</span>}
            {!data.branch.ok && (
              <span className="font-sans text-amber-300 inline-flex items-center gap-1">
                · {data.branch.drawing ? <>drawing <RefreshCw size={11} className="animate-spin" /></> : 'not drawn yet'}
              </span>
            )}
          </button>
        )}
      </p>
      {data.columns.map((c) => (
        <p key={c.title} className="absolute text-[14px] uppercase tracking-[0.14em] font-semibold"
           style={{ left: c.x, top: FRAME_HEAD, color: c.color }}>
          {c.title}
        </p>
      ))}
    </div>
  );
}

/** The database drawn as a frame around the tables it holds. */
function DbFrame({ data }: NodeProps<DbData>) {
  const { db, width, height } = data;
  return (
    <div
      className="rounded-2xl border border-dashed pointer-events-none"
      style={{ width, height, borderColor: '#2dd4bf55', background: 'rgba(45,212,191,0.04)' }}
    >
      <p className="px-3.5 pt-2.5 text-[15px] font-semibold flex items-center gap-2" style={{ color: '#2dd4bf' }}>
        <Database size={16} />
        {db.engine}
        <span className="font-normal text-brand-mute">
          · {db.tables} {db.tables === 1 ? 'table' : 'tables'}
          {db.also.length > 0 && ` · also ${db.also.join(', ')} in dev`}
        </span>
      </p>
    </div>
  );
}

const NODE_TYPES = { cluster: ClusterCard, lane: LaneHead, db: DbFrame, repo: RepoFrame };
const EDGE_TYPES = { pulse: PulseEdge };

// ─── Lighting ───────────────────────────────────────────────────
function lightUp(view: ArchitectureView | null, active: Set<string>) {
  const lit = new Set<string>();
  const implied = new Set<string>();
  if (!view) return { lit, implied };
  for (const id of active) {
    const c = view.index[id];
    if (c) lit.add(c);
  }
  // Two hops upstream: whoever calls, fetches, or reads a lit box.
  let frontier = new Set(lit);
  for (let hop = 0; hop < 2; hop += 1) {
    const next = new Set<string>();
    for (const e of view.edges) {
      if (frontier.has(e.target) && !lit.has(e.source) && !implied.has(e.source)) {
        implied.add(e.source);
        next.add(e.source);
      }
    }
    frontier = next;
  }
  return { lit, implied };
}

function activityLine(focus: WorkEvent | null, lit: number, implied: number): string | null {
  if (!focus) return null;
  const file = focus.path ? focus.path.split('/').slice(-2).join('/') : '';
  if (focus.who) {
    // A linked editor: name the developer, not the agent.
    const did = focus.type === 'edit' ? 'saved' : `is reading (${focus.tool})`;
    return `${focus.who} ${did} ${file}${focus.branch ? ` on ${focus.branch}` : ''}`;
  }
  const reachOf = lit ? ` · ${lit} ${lit === 1 ? 'module' : 'modules'} in play, ${implied} upstream` : '';
  if (focus.via === 'evariste') {
    const symbol = focus.path ? focus.path.split('.').slice(-2).join('.') : '';
    if (focus.tool === 'annotate') {
      return `Évariste noted ${symbol || 'a node'}${focus.label ? ` #${focus.label}` : ''}`;
    }
    return `Évariste ${focus.tool}${symbol ? ` · ${symbol}` : ''}${reachOf}`;
  }
  const verb = focus.type === 'edit' ? 'Editing' : focus.type === 'done' ? 'Landed' : 'Reading';
  const what = focus.type === 'done'
    ? `${focus.node_ids.length} ${focus.node_ids.length === 1 ? 'symbol' : 'symbols'}`
      + (focus.verified ? ` · ${focus.verified} stamped verified` : '')
    : file || focus.tool;
  return `${verb} ${what}${reachOf}`;
}

// ─── Layout ─────────────────────────────────────────────────────
/** Distinct repos on the map, in a stable order (colors follow it). */
function reposOf(view: ArchitectureView): string[] {
  return [...new Set(view.nodes.map((c) => c.repo).filter((r): r is string => !!r))].sort();
}

/** Clusters left after the repo filter; unowned boxes always stay. */
function visibleClusters(view: ArchitectureView, hidden: Set<string>): ArchCluster[] {
  return view.nodes.filter((c) => !c.repo || !hidden.has(c.repo));
}

/**
 * Order the boxes of each lane so edges cross as little as possible.
 *
 * This is the barycenter heuristic of layered graph drawing: a box
 * moves to the average row of its neighbours in the lanes already
 * placed. Sweeping left→right then right→left a few times converges
 * on a picture where connected boxes sit at the same height. Tables
 * stay grouped by database so the frames don't overlap.
 */
function orderLanes(
  lanes: ArchCluster[][],
  edges: ArchitectureView['edges'],
  dbRank: Map<string, number>,
): ArchCluster[][] {
  const laneOf = new Map<string, number>();
  lanes.forEach((lane, i) => lane.forEach((c) => laneOf.set(c.id, i)));
  const near = new Map<string, string[]>();
  const link = (a: string, b: string) => near.set(a, [...(near.get(a) ?? []), b]);
  for (const e of edges) {
    if (!laneOf.has(e.source) || !laneOf.has(e.target) || laneOf.get(e.source) === laneOf.get(e.target)) continue;
    link(e.source, e.target);
    link(e.target, e.source);
  }
  const dbKey = (c: ArchCluster) => (c.db ? dbRank.get(c.db) ?? 0 : -1);
  const out = lanes.map((lane) =>
    [...lane].sort((a, b) => dbKey(a) - dbKey(b) || (a.repo ?? '').localeCompare(b.repo ?? '') || b.count - a.count),
  );
  // Rows are centred, so a row's position is its offset from the middle.
  const pos = new Map<string, number>();
  const place = (lane: ArchCluster[]) => lane.forEach((c, r) => pos.set(c.id, r - (lane.length - 1) / 2));
  out.forEach(place);
  for (let sweep = 0; sweep < 4; sweep += 1) {
    const forward = sweep % 2 === 0;
    const order = out.map((_, i) => i);
    if (!forward) order.reverse();
    for (const i of order.slice(1)) {
      const bary = (c: ArchCluster) => {
        const side = (near.get(c.id) ?? []).filter((n) => (forward ? laneOf.get(n)! < i : laneOf.get(n)! > i));
        if (side.length === 0) return pos.get(c.id)!;
        return side.reduce((sum, n) => sum + pos.get(n)!, 0) / side.length;
      };
      const score = new Map(out[i].map((c) => [c.id, bary(c)]));
      out[i].sort((a, b) => dbKey(a) - dbKey(b) || score.get(a.id)! - score.get(b.id)!);
      place(out[i]);
    }
  }
  return out;
}

function laneHeight(lane: ArchCluster[]): number {
  if (lane.length === 0) return 0;
  const frames = new Set(lane.map((c) => c.db).filter(Boolean)).size;
  return lane.length * (CARD_H + CARD_GAP) - CARD_GAP + frames * (DB_HEAD + DB_PAD + CARD_GAP);
}

function layout(
  view: ArchitectureView,
  lit: Set<string>,
  implied: Set<string>,
  focusId: string | null,
  hidden: Set<string>,
  sizes: Map<string, number>,
  work: { live: Mark | null; trail: Map<string, Trace[]>; now: number },
  versions: { of: Map<string, FrameBranch>; onBranch: (repo: string) => void },
): { nodes: RFNode[]; edges: RFEdge[] } {
  const repos = reposOf(view);
  const shown = visibleClusters(view, hidden);
  const shownIds = new Set(shown.map((c) => c.id));
  const visibleEdges = view.edges.filter((e) => shownIds.has(e.source) && shownIds.has(e.target));
  const neighbors = new Set<string>();
  if (focusId) {
    neighbors.add(focusId);
    for (const e of visibleEdges) {
      if (e.source === focusId) neighbors.add(e.target);
      if (e.target === focusId) neighbors.add(e.source);
    }
  }
  const glowing = lit.size > 0;
  const dbRank = new Map(view.databases.map((d, i) => [d.id, i]));
  const dbById = new Map(view.databases.map((d) => [d.id, d]));
  const nodes: RFNode[] = [];

  const card = (c: ArchCluster, x: number, y: number) => {
    const light: Light = lit.has(c.id) ? 'active' : implied.has(c.id) ? 'implied' : null;
    const dim = focusId ? !neighbors.has(c.id) : glowing && light === null;
    nodes.push({
      id: c.id, type: 'cluster',
      position: { x, y },
      data: {
        cluster: c, light, dim, picked: c.id === focusId,
        // The repo frame already names the repo.
        repo: null,
        folded: sizes.get(c.id) ?? 0,
        live: light === 'active' ? work.live : null,
        trail: work.trail.get(c.id) ?? [],
        now: work.now,
      } satisfies CardData,
      draggable: false,
    });
  };

  // One block per repo, plus one per database for its tables. A block
  // only has columns for the layers it actually holds.
  type Block = {
    key: string; repo: string | null; db: string | null; side: number;
    lanes: typeof LANES[number][]; cols: ArchCluster[][];
    width: number; height: number; inner: number;
  };
  const members = new Map<string, ArchCluster[]>();
  for (const c of shown) {
    const key = c.layer === 'data' && c.db ? `db:${c.db}` : `repo:${c.repo ?? ''}`;
    members.set(key, [...(members.get(key) ?? []), c]);
  }
  const blocks: Block[] = [...members.entries()].map(([key, boxes]) => {
    const db = key.startsWith('db:') ? boxes[0].db : null;
    const lanes = LANES.filter((l) => boxes.some((c) => c.layer === l.id));
    const cols = orderLanes(lanes.map((l) => boxes.filter((c) => c.layer === l.id)), visibleEdges, dbRank);
    const inner = Math.max(...cols.map(laneHeight));
    const backend = lanes.some((l) => BACK_LAYERS.has(l.id)) || lanes.every((l) => l.id === 'api');
    const across = lanes.length * COL_W + (lanes.length - 1) * COL_GAP;
    return {
      key, db, repo: db ? null : boxes[0].repo, side: db ? 2 : backend ? 1 : 0, lanes, cols, inner,
      width: db ? across : across + 2 * FRAME_PAD,
      height: db ? inner : FRAME_HEAD + LAYER_HEAD + inner + FRAME_PAD,
    };
  });

  // Three sides, left to right the way a request travels: frontends,
  // backends, databases. Each side stacks its blocks; repos never share
  // a column with another repo.
  const sides = [0, 1, 2].map((s) => blocks
    .filter((b) => b.side === s)
    .sort((a, b) => (a.repo === null ? 1 : 0) - (b.repo === null ? 1 : 0) || (a.repo ?? '').localeCompare(b.repo ?? '')));
  let left = 0;
  sides.forEach((side, s) => {
    if (side.length === 0) return;
    const sideW = Math.max(...side.map((b) => b.width));
    nodes.push({
      id: `side:${s}`, type: 'lane', position: { x: left, y: 0 },
      data: { title: SIDE_TITLES[s], color: '#a8a8b8', sub: `${side.length} ${s === 2 ? 'databases' : side.length === 1 ? 'repo' : 'repos'}` },
      draggable: false, selectable: false,
    });
    // Sides start at the same top, so the map opens on boxes, not on the
    // empty margin a shorter side would leave above itself.
    let top = HEAD_H;
    for (const block of side) {
      placeBlock(block, left, top);
      top += block.height + FRAME_GAP;
    }
    left += sideW + SIDE_GAP;
  });

  function placeBlock(block: Block, left: number, top: number) {
    const framed = !block.db;
    if (framed) {
      nodes.push({
        id: `frame:${block.key}`, type: 'repo', position: { x: left, y: top },
        data: {
          repo: block.repo ?? 'shared', color: block.repo ? repoColor(block.repo, repos) : '#8a8aa8',
          width: block.width, height: block.height,
          boxes: block.cols.reduce((n, l) => n + l.length, 0),
          columns: block.lanes.map((l, i) => ({ title: l.title, color: l.color, x: FRAME_PAD + i * (COL_W + COL_GAP) })),
          branch: block.repo ? versions.of.get(block.repo) ?? null : null,
          onBranch: versions.onBranch,
        } satisfies FrameData,
        draggable: false, selectable: false, zIndex: -1,
      });
    }
    block.cols.forEach((clusters, i) => {
      const x = left + (framed ? FRAME_PAD : 0) + i * (COL_W + COL_GAP);
      let y = top + (framed ? FRAME_HEAD + LAYER_HEAD : 0) + (block.inner - laneHeight(clusters)) / 2;
      let frame: { id: string; top: number } | null = null;
      const closeFrame = () => {
        if (!frame) return;
        const db = dbById.get(frame.id);
        if (db) {
          nodes.push({
            id: `dbframe:${frame.id}`, type: 'db', position: { x: x - DB_PAD, y: frame.top },
            data: { db, width: COL_W + 2 * DB_PAD, height: y - CARD_GAP + DB_PAD - frame.top } satisfies DbData,
            draggable: false, selectable: false, zIndex: -1,
          });
        }
        y += DB_PAD + CARD_GAP;
        frame = null;
      };
      clusters.forEach((c) => {
        if ((c.db ?? null) !== (frame?.id ?? null)) {
          closeFrame();
          if (c.db) {
            frame = { id: c.db, top: y };
            y += DB_HEAD;
          }
        }
        card(c, x, y);
        y += CARD_H + CARD_GAP;
      });
      closeFrame();
    });
  }

  const laneOf = new Map(shown.map((c) => [c.id, c.layer]));
  const edges: RFEdge[] = [];
  for (const e of visibleEdges) {
    const sameLane = laneOf.get(e.source) === laneOf.get(e.target);
    const touched = focusId !== null && (e.source === focusId || e.target === focusId);
    // Edges inside one lane only show for the picked box; across
    // lanes they are always drawn, faint until something is picked.
    if (sameLane && !touched) continue;
    const hot = (lit.has(e.target) || lit.has(e.source)) && (implied.has(e.source) || lit.has(e.source));
    // A check on two boxes verifies the edge between them; a check on
    // one box runs along every edge it has. Reads and edits flow on
    // the edges that carry the change upstream.
    const checking = work.live === 'verify' || work.live === 'annotate';
    const pulse: Mark | null = !work.live ? null
      : checking
        ? (lit.size > 1 ? lit.has(e.source) && lit.has(e.target) : lit.has(e.source) || lit.has(e.target)) ? work.live : null
        : hot ? work.live : null;
    const opacity = focusId ? (touched ? 0.95 : 0.05) : glowing ? (hot || pulse ? 0.9 : 0.06) : 0.32;
    edges.push({
      id: `${e.source}->${e.target}:${e.kind}`,
      source: e.source,
      target: e.target,
      type: 'pulse',
      data: {
        step: sameLane,
        pulse: focusId ? null : pulse,
        reverse: work.live === 'edit' && lit.has(e.target) && !lit.has(e.source),
      } satisfies EdgeData,
      style: {
        stroke: hot ? LANE_COLOR[laneOf.get(e.target) ?? 'api'] : EDGE_COLOR[e.kind] ?? '#3a3b42',
        strokeWidth: 1 + Math.min(3.5, Math.log2(e.weight + 1)),
        opacity,
        strokeDasharray: e.kind === 'http' || e.kind === 'fk' ? '5 4' : undefined,
      },
    });
  }
  return { nodes, edges };
}

// ─── Panels ─────────────────────────────────────────────────────
/** One repo's versions beside the map: the branch the map shows (the
 *  chat's, or its own), the chat's and Live's, and every branch over time. */
function RepoVersionPanel({ repo, busy, drawing, error, onClose, onSwitch, onShow, onPull }: {
  repo: RepoGit;
  busy: string | null;
  /** The server is redrawing the graph. */
  drawing: boolean;
  error: string | null;
  onClose: () => void;
  onSwitch: (branch: string, views: GitView[]) => void;
  onShow: (view: 'graph' | 'live', branch: string | null) => void;
  onPull: () => void;
}) {
  const here = repo.branches.find((b) => b.current);
  const moving = busy !== null && busy !== 'load' && busy !== 'fetch';
  const want = branchOf(repo, 'graph');
  const g = repo.graph;
  const fresh = !!g && g.source === 'checkout' && g.branch === want && (repo.graph_pin ? true : g.sha === repo.sha);
  // Lanes apply to the map alone unless more views are ticked.
  const apply = (branch: string, views: GitView[]) =>
    views.length === 1 && views[0] === 'graph' ? onShow('graph', branch) : onSwitch(branch, views);
  return (
    <aside className="w-[460px] flex-shrink-0 surface overflow-hidden flex flex-col" style={{ height: 'calc(100vh - 280px)', minHeight: 460 }}>
      <div className="h-12 px-4 flex items-center justify-between border-b border-brand-border">
        <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-brand-text">
          <GitBranch size={15} className="text-brand-mute" /> {shortRepo(repo.repo)}
        </span>
        <button type="button" onClick={onClose} className="text-brand-mute hover:text-brand-text" aria-label="Close">
          <X size={15} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <ViewList repo={repo} order={['graph', 'chat', 'live']} disabled={busy !== null}
                  onChat={(b) => onSwitch(b, chatViews(repo))} onShow={onShow} />
        {!fresh && (drawing ? (
          <p className="text-[13px] text-brand-mute flex items-center gap-2">
            <RefreshCw size={13} className="animate-spin" /> Évariste is drawing {want}…
          </p>
        ) : (
          // Re-sending the current choice: the server redraws a map that lags its branch.
          <Button size="sm" disabled={busy !== null} onClick={() => onShow('graph', repo.graph_pin ?? null)}>
            Draw {want}
          </Button>
        ))}
        {here && here.behind > 0 && (
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={onPull}>Pull {here.behind} new</Button>
        )}
        {moving && (
          <p className="text-[13px] text-brand-mute flex items-center gap-2">
            <RefreshCw size={13} className="animate-spin" /> Évariste is redrawing the map…
          </p>
        )}
        {error && <p className="text-[13px] text-brand-danger">{error}</p>}
        <BranchLanes repo={repo} disabled={busy !== null} onApply={apply} limit={6} defaultViews={['graph']} />
      </div>
    </aside>
  );
}

function ClusterPanel({
  projectId, view, cluster, onClose, onPickCluster,
}: {
  projectId: string;
  view: ArchitectureView;
  cluster: ArchCluster;
  onClose: () => void;
  onPickCluster: (id: string) => void;
}) {
  const [symbol, setSymbol] = useState<string | null>(null);
  useEffect(() => setSymbol(null), [cluster.id]);
  const byId = useMemo(() => new Map(view.nodes.map((c) => [c.id, c])), [view]);
  const inbound = view.edges.filter((e) => e.target === cluster.id);
  const outbound = view.edges.filter((e) => e.source === cluster.id);
  const color = LANE_COLOR[cluster.layer];
  const isTable = cluster.module === 'sql table';
  const isModel = cluster.layer === 'data' && !isTable;
  const tableIds = useMemo(
    () => new Map(view.nodes.filter((c) => c.table).map((c) => [c.table!.toLowerCase(), c.id])),
    [view],
  );

  return (
    <aside className="w-[360px] flex-shrink-0 surface overflow-hidden flex flex-col" style={{ height: 'calc(100vh - 280px)', minHeight: 460 }}>
      <div className="h-11 px-4 flex items-center justify-between border-b border-brand-border">
        {symbol ? (
          <button type="button" onClick={() => setSymbol(null)} className="inline-flex items-center gap-1 text-[12px] text-brand-mute hover:text-brand-text">
            <ArrowLeft size={12} /> {cluster.label}
          </button>
        ) : (
          <span className="text-[10px] uppercase tracking-[0.16em] font-semibold" style={{ color }}>
            {LANES.find((l) => l.id === cluster.layer)?.title}
          </span>
        )}
        <button type="button" onClick={onClose} className="text-brand-mute hover:text-brand-text" aria-label="Close">
          <X size={14} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {symbol ? (
          <NodeInsight projectId={projectId} nodeId={symbol} onPick={setSymbol} />
        ) : (
          <div className="p-4 space-y-5 text-[12px]">
            <header>
              <h4 className="text-[15px] font-semibold text-brand-text">{cluster.label}</h4>
              {cluster.module && !isTable && (
                <p className="font-mono text-[11px] text-brand-mute break-all mt-0.5">{cluster.module.split('::').pop()}</p>
              )}
              {cluster.repo && <p className="text-[11px] text-brand-mute mt-0.5">{cluster.repo}</p>}
            </header>
            {isModel && cluster.fields.length > 0 && (
              <section className="space-y-1.5">
                <h5 className="text-[10px] uppercase tracking-[0.14em] text-brand-mute">Columns</h5>
                <FieldList
                  fields={cluster.fields}
                  onPickTable={(t) => { const id = tableIds.get(t.toLowerCase()); if (id) onPickCluster(id); }}
                />
              </section>
            )}
            {Object.keys(cluster.labels).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(cluster.labels).map(([l, n]) => (
                  <span key={l} className="px-2 py-0.5 rounded-full border border-brand-border text-[10px] text-brand-mute">
                    {l} · {n}
                  </span>
                ))}
              </div>
            )}
            <Flow title={isTable ? 'Used by' : 'Depends on it'} rows={inbound.map((e) => ({ id: e.source, kind: e.kind, weight: e.weight }))} byId={byId} onPick={onPickCluster} />
            {!isTable && (
              <Flow title="It depends on" rows={outbound.map((e) => ({ id: e.target, kind: e.kind, weight: e.weight }))} byId={byId} onPick={onPickCluster} />
            )}
            {cluster.layer === 'schema' && cluster.members.length > 0 && (
              <section className="space-y-3">
                <h5 className="text-[10px] uppercase tracking-[0.14em] text-brand-mute">Schemas</h5>
                {cluster.members.map((m) => (
                  <div key={m.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setSymbol(m.id)}
                      className="inline-flex items-center gap-1.5 font-medium text-brand-text hover:text-brand-accent"
                    >
                      <Braces size={11} style={{ color }} /> {m.label}
                    </button>
                    {m.fields.length > 0 && <FieldList fields={m.fields} />}
                  </div>
                ))}
              </section>
            )}
            {!isTable && cluster.layer !== 'schema' && cluster.members.length > 0 && (
              <section className="space-y-1.5">
                <h5 className="text-[10px] uppercase tracking-[0.14em] text-brand-mute">{isModel ? 'Model' : 'Symbols'}</h5>
                {cluster.members.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSymbol(m.id)}
                    className="w-full text-left flex items-center justify-between gap-2 py-1 px-2 -mx-2 rounded-lg hover:bg-white/5"
                  >
                    <span className="truncate text-brand-text">{m.route ?? m.label}</span>
                    {m.labels.length > 0 && (
                      <span className="flex-shrink-0 text-[10px] text-brand-mute">{m.labels.slice(0, 2).join(' · ')}</span>
                    )}
                  </button>
                ))}
                {cluster.count > cluster.members.length && (
                  <p className="text-[11px] text-brand-mute">+{cluster.count - cluster.members.length} more</p>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

/** Columns of a table or fields of a schema, one row each. A foreign
 *  key is a link to the table it references. */
function FieldList({ fields, onPickTable }: { fields: ArchField[]; onPickTable?: (table: string) => void }) {
  return (
    <div className="rounded-lg border border-brand-border divide-y divide-brand-border/60">
      {fields.map((f) => (
        <div key={f.name} className="flex items-center justify-between gap-2 px-2 py-1">
          <span className="inline-flex items-center gap-1.5 min-w-0 font-mono text-[11px] text-brand-text">
            {f.pk && <KeyRound size={10} className="text-amber-300 flex-shrink-0" />}
            <span className="truncate">{f.name}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 flex-shrink-0 font-mono text-[10.5px] text-brand-mute">
            {f.fk && (
              <button
                type="button"
                disabled={!onPickTable}
                onClick={() => onPickTable?.(f.fk!)}
                className="inline-flex items-center gap-0.5 text-[#5eead4] hover:underline disabled:no-underline"
              >
                <Link2 size={10} /> {f.fk}
              </button>
            )}
            <span className="truncate max-w-[120px]">{f.type}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function Flow({
  title, rows, byId, onPick,
}: {
  title: string;
  rows: { id: string; kind: string; weight: number }[];
  byId: Map<string, ArchCluster>;
  onPick: (id: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="space-y-1.5">
      <h5 className="text-[10px] uppercase tracking-[0.14em] text-brand-mute">{title}</h5>
      {rows.slice(0, 12).map((r) => {
        const c = byId.get(r.id);
        if (!c) return null;
        return (
          <button
            key={`${r.id}-${r.kind}`}
            type="button"
            onClick={() => onPick(r.id)}
            className="w-full flex items-center justify-between gap-2 text-left hover:text-brand-accent"
          >
            <span className="inline-flex items-center gap-2 truncate text-brand-text">
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: LANE_COLOR[c.layer] }} />
              {c.label}
            </span>
            <span className="text-[10px] flex-shrink-0" style={{ color: EDGE_COLOR[r.kind] }}>
              {r.kind} ×{r.weight}
            </span>
          </button>
        );
      })}
    </section>
  );
}

// ─── Work trail ─────────────────────────────────────────────────
/**
 * Remembers, per box, what happened to it in the last ``TRAIL_MS``:
 * the socket only holds the latest event, the trail keeps the ones
 * before it so the map shows the path of the turn, not one spot.
 *
 * Each socket message is a new ``focus`` object, so the effect runs
 * once per event. ``now`` ticks every second while anything is on the
 * trail, which ages the badges and drops the expired ones.
 */
function useWorkTrail(view: ArchitectureView | null, focus: WorkEvent | null) {
  const [trail, setTrail] = useState<Map<string, Trace[]>>(() => new Map());
  const [now, setNow] = useState(() => Date.now());
  const seen = useRef<WorkEvent | null>(null);

  useEffect(() => {
    if (!view || !focus || focus === seen.current || focus.type === 'graph' || focus.type === 'presence') return;
    seen.current = focus;
    const mark = markOf(focus);
    const at = Date.now();
    const boxes = new Set(focus.node_ids.map((id) => view.index[id]).filter(Boolean));
    if (boxes.size === 0) return;
    setTrail((prev) => {
      const next = new Map(prev);
      for (const box of boxes) {
        // One badge per kind of event, the newest first.
        const kept = (next.get(box) ?? []).filter((t) => t.mark !== mark);
        next.set(box, [{ mark, at, note: focus.label }, ...kept]);
      }
      return next;
    });
    setNow(at);
  }, [view, focus]);

  const busy = trail.size > 0;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setTrail((prev) => {
        const next = new Map<string, Trace[]>();
        for (const [box, list] of prev) {
          const fresh = list.filter((x) => t - x.at < TRAIL_MS);
          if (fresh.length) next.set(box, fresh);
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [busy]);

  return { trail, now };
}

/** Where the map opens: the whole project when it is readable at that
 *  size, else its top-left corner at ``READ_ZOOM``. */
function openAt(rf: ReactFlowInstance, nodes: RFNode[], box: DOMRect | undefined) {
  if (!box || nodes.length === 0) return;
  let w = 0;
  let h = 0;
  for (const n of nodes) {
    const d = n.data as { width?: number; height?: number };
    w = Math.max(w, n.position.x + (n.type === 'cluster' ? COL_W : d.width ?? COL_W));
    h = Math.max(h, n.position.y + (n.type === 'cluster' ? CARD_H : d.height ?? HEAD_H));
  }
  const pad = 32;
  const fit = Math.min((box.width - 2 * pad) / w, (box.height - 2 * pad) / h, FIT.maxZoom);
  if (fit >= READ_ZOOM) {
    rf.setViewport({ x: (box.width - w * fit) / 2, y: (box.height - h * fit) / 2, zoom: fit });
  } else {
    // Room on top for the activity pill that floats over the map.
    rf.setViewport({ x: pad, y: pad + 28, zoom: READ_ZOOM });
  }
}

/** Glide the camera to the boxes being worked on when they are off
 *  screen, so the work is always in view. Never zooms out below
 *  ``READ_ZOOM``. */
function follow(rf: ReactFlowInstance, nodes: RFNode[], lit: Set<string>, box: DOMRect | undefined) {
  if (!box || box.width < 120 || box.height < 120) return;
  const boxes = nodes.filter(
    (n) => lit.has(n.id) && Number.isFinite(n.position?.x) && Number.isFinite(n.position?.y),
  );
  if (boxes.length === 0) return;
  const cx = boxes.reduce((s, n) => s + n.position.x + COL_W / 2, 0) / boxes.length;
  const cy = boxes.reduce((s, n) => s + n.position.y + CARD_H / 2, 0) / boxes.length;
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
  const vp = rf.getViewport();
  const zoom = Number.isFinite(vp.zoom) && vp.zoom > 0 ? vp.zoom : READ_ZOOM;
  const x = Number.isFinite(vp.x) ? vp.x : 0;
  const y = Number.isFinite(vp.y) ? vp.y : 0;
  const sx = cx * zoom + x;
  const sy = cy * zoom + y;
  const margin = Math.min(120, box.width / 4, box.height / 4);
  if (sx > margin && sx < box.width - margin && sy > margin && sy < box.height - margin) return;
  rf.setCenter(cx, cy, { zoom: Math.max(zoom, READ_ZOOM), duration: 500 });
}

// ─── Map ────────────────────────────────────────────────────────
type Shape = 'map' | 'flow' | 'matrix' | 'knowledge';
const SHAPES: ReadonlyArray<readonly [Shape, string]> = [
  ['map', 'Map'],
  ['flow', 'Flow'],
  ['matrix', 'Matrix'],
  ['knowledge', 'Knowledge Graph'],
];

function MapInner({ projectId }: { projectId: string }) {
  const api = useApi();
  const [view, setView] = useState<ArchitectureView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [shape, setShape] = useState<Shape>('map');
  const { active, focus } = useProjectActivity(projectId);

  const load = useCallback(async () => {
    try {
      const next = await api.getProjectArchitecture(projectId);
      setView((prev) => (next.nodes.length === 0 && prev && prev.nodes.length > 0 ? prev : next));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, projectId]);

  useEffect(() => { void load(); }, [load]);

  // A landed turn or a fresh scan carries the new snapshot version.
  const landedVersion = focus?.version ?? null;
  const shownVersion = view?.version ?? null;
  useEffect(() => {
    if (landedVersion && landedVersion !== shownVersion) void load();
  }, [landedVersion, shownVersion, load]);
  // A branch change anywhere (Git tab, this panel) rebuilt the graph.
  const gitVersion = useGit(projectId).state?.graph_version ?? null;
  const seenGit = useRef(gitVersion);
  useEffect(() => {
    if (gitVersion === seenGit.current) return;
    seenGit.current = gitVersion;
    if (gitVersion && gitVersion !== shownVersion) void load();
  }, [gitVersion, shownVersion, load]);

  const grouped = useMemo(() => (view ? groupView(view, hidden, opened) : null), [view, hidden, opened]);
  const shownView = grouped?.view ?? null;
  const { lit, implied } = useMemo(() => lightUp(shownView, active), [shownView, active]);
  const { trail, now } = useWorkTrail(shownView, focus);
  // Which branch and commit each repo frame was drawn from.
  const git = useGit(projectId);
  const [branchRepo, setBranchRepo] = useState<string | null>(null);
  const drawing = !!git.state?.graph_drawing;
  const versionsOf = useMemo(() => {
    const of = new Map<string, FrameBranch>();
    for (const r of git.state?.repos ?? []) {
      const g = r.graph;
      if (!g) continue;
      const want = branchOf(r, 'graph');
      // Following the chat, the map is fresh at the chat's commit; pinned, on its branch.
      const ok = g.source === 'checkout' && g.branch === want && (r.graph_pin ? true : g.sha === r.sha);
      // The chip names the branch the map is for, never what an older draw came from.
      of.set(r.repo, {
        name: want,
        sha: ok ? g.sha : '',
        ok,
        drawing: !ok && drawing,
        pinned: !!r.graph_pin,
        note: !ok ? (drawing ? `Évariste is drawing ${want}.` : `Not drawn from ${want} yet. Click to draw it.`)
          : r.graph_pin ? `Shows ${want}, its own branch; the chat is on ${r.current}. Click to change.`
          : `Follows the chat: ${want} @ ${g.sha.slice(0, 7)}. Click to change.`,
      });
    }
    return of;
  }, [git.state, drawing]);
  // ``useCallback`` keeps one function across renders, so the layout
  // memo below does not rebuild every node each time this renders.
  const onBranch = useCallback((repo: string) => { setPicked(null); setBranchRepo(repo); }, []);
  const live = focus && lit.size > 0 ? markOf(focus) : null;
  const work = useMemo<MapWork>(
    () => ({ lit, implied, color: MARK[live ?? 'read'].color }),
    [lit, implied, live],
  );
  const { nodes, edges } = useMemo(
    () => (shownView && grouped
      ? layout(shownView, lit, implied, picked, hidden, grouped.sizes, { live, trail, now }, { of: versionsOf, onBranch })
      : { nodes: [], edges: [] }),
    [shownView, grouped, lit, implied, picked, hidden, live, trail, now, versionsOf, onBranch],
  );
  // ``onInit`` runs once per mount of the map, with the nodes of that
  // render; the ref hands it the latest ones without re-creating it.
  const wrap = useRef<HTMLDivElement>(null);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const onInit = useCallback(
    (rf: ReactFlowInstance) => openAt(rf, nodesRef.current, wrap.current?.getBoundingClientRect()),
    [],
  );
  // ``useReactFlow`` reaches the same instance from outside <ReactFlow>,
  // through the provider around this component. Each event is a new
  // ``lit`` set, so this runs once per event.
  const rf = useReactFlow();
  useEffect(() => {
    if (shape === 'map' && lit.size > 0) follow(rf, nodesRef.current, lit, wrap.current?.getBoundingClientRect());
  }, [rf, lit, shape]);
  // A group opens instead of being picked; anything else toggles the panel.
  const pick = (id: string | null) => {
    if (id && isGroup(id)) {
      setOpened((prev) => new Set(prev).add(id));
      setPicked(null);
    } else {
      setPicked(id);
    }
  };
  const repos = useMemo(() => (view ? reposOf(view) : []), [view]);
  // A box per repo, so each chip can say how much of the map it owns.
  const boxesPerRepo = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of view?.nodes ?? []) if (c.repo) counts.set(c.repo, (counts.get(c.repo) ?? 0) + 1);
    return counts;
  }, [view]);
  const toggleRepo = (repo: string) => {
    setPicked(null);
    // Copy, then mutate the copy: React only re-renders on a new Set.
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(repo)) next.delete(repo);
      else next.add(repo);
      return next.size === repos.length ? new Set() : next;
    });
  };
  const cluster = picked && shownView ? shownView.nodes.find((c) => c.id === picked) ?? null : null;
  const line = activityLine(focus, lit.size, implied.size);

  if (error && !view) return <p className="text-[13px] text-brand-danger">{error}</p>;
  if (!view) return <p className="text-[12px] text-brand-mute">Building the architecture…</p>;
  if (view.nodes.length === 0) {
    return (
      <EmptyState
        icon={<Layers size={18} />}
        title="No graph yet"
        description="Attach a repo and scan it. The map groups what Évariste finds into interface, API, services, integrations and data."
      />
    );
  }

  return (
    <div className="space-y-2">
      {error && <p className="text-[12px] text-brand-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-3">
          <Segmented value={shape} options={SHAPES} onChange={(s) => { setShape(s); setPicked(null); }} />
        </span>
        {repos.length > 1 && <span className="text-[10px] uppercase tracking-[0.16em] text-brand-mute mr-1">Repos</span>}
        {repos.length > 1 && repos.map((r) => {
          const on = !hidden.has(r);
          const color = repoColor(r, repos);
          return (
            <button
              key={r}
              type="button"
              onClick={() => toggleRepo(r)}
              title={r}
              className={[
                'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border text-[11.5px] transition-colors',
                on ? 'text-brand-text bg-brand-panel' : 'text-brand-mute/60 border-brand-border/50 line-through',
              ].join(' ')}
              style={on ? { borderColor: `${color}66` } : undefined}
            >
              <span className="w-2 h-2 rounded-full" style={{ background: on ? color : 'transparent', border: `1px solid ${color}` }} />
              {shortRepo(r)}
              <span className="text-brand-mute">{boxesPerRepo.get(r) ?? 0}</span>
            </button>
          );
        })}
        {hidden.size > 0 && (
          <button type="button" onClick={() => setHidden(new Set())} className="text-[11px] text-brand-mute hover:text-brand-text ml-1">
            Show all
          </button>
        )}
        {view.databases.map((d) => (
          <span key={d.id} className="ml-auto inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-[#2dd4bf44] text-[11.5px] text-[#5eead4]">
            <Database size={11} /> {d.engine} · {d.tables} tables
          </span>
        ))}
      </div>
    <div className="flex gap-3">
      <div ref={wrap} className="flex-1 min-w-0 surface overflow-hidden relative" style={{ height: 'calc(100vh - 280px)', minHeight: 460 }}>
        {shape === 'flow' && <ArchFlow view={shownView ?? view} layers={LANES} repos={repos} height={620} work={work} />}
        {shape === 'matrix' && (
          <ArchMatrix view={shownView ?? view} layers={LANES} repos={repos} picked={picked} onPick={pick} work={work} />
        )}
        {shape === 'knowledge' && (
          <KnowledgeGraphView projectId={projectId} version={shownVersion} />
        )}
        {shape !== 'map' && line && (
          <div
            className="absolute z-10 bottom-3 left-3 inline-flex items-center gap-2 h-9 px-3.5 rounded-full border text-[14px] text-brand-text backdrop-blur pointer-events-none"
            style={{ borderColor: `${work.color}88`, background: `${work.color}1a` }}
          >
            <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: work.color ?? undefined }} />
            {line}
          </div>
        )}
        {shape === 'map' && <>
        <div className="absolute z-10 top-3 left-3 right-3 flex items-center justify-between gap-3 pointer-events-none">
          <div
            className={[
              'pointer-events-auto inline-flex items-center gap-2 h-9 px-3.5 rounded-full border text-[14px] transition-colors backdrop-blur',
              line ? 'text-brand-text' : 'border-brand-border bg-brand-ink/70 text-brand-mute',
            ].join(' ')}
            style={line ? {
              borderColor: `${MARK[live ?? 'read'].color}88`,
              background: `${MARK[live ?? 'read'].color}1a`,
              boxShadow: `0 0 18px ${MARK[live ?? 'read'].color}33`,
            } : undefined}
          >
            <span
              className={`w-2 h-2 rounded-full ${line ? 'animate-pulse' : 'bg-brand-mute/60'}`}
              style={line ? { background: MARK[live ?? 'read'].color } : undefined}
            />
            {line ?? 'Idle. Boxes light up while Évariste reads, edits and checks them.'}
          </div>
          <div className="pointer-events-auto flex items-center gap-3 text-[12px] text-brand-mute">
            {Object.entries(EDGE_COLOR).map(([k, c]) => (
              <span key={k} className="inline-flex items-center gap-1">
                <span className="w-3 h-[2px]" style={{ background: c }} />{k}
              </span>
            ))}
            {opened.size > 0 && (
              <button type="button" onClick={() => setOpened(new Set())} className="hover:text-brand-text">
                Regroup
              </button>
            )}
            <button type="button" onClick={() => void load()} className="hover:text-brand-text" aria-label="Reload">
              <RefreshCw size={12} />
            </button>
          </div>
        </div>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodeClick={(_, n) => { if (n.type === 'cluster') pick(n.id === picked ? null : n.id); }}
          onPaneClick={() => setPicked(null)}
          onInit={onInit}
          minZoom={0.15}
          proOptions={{ hideAttribution: true }}
          nodesConnectable={false}
        >
          <Controls showInteractive={false} position="bottom-left" fitViewOptions={FIT} />
        </ReactFlow>
        </>}
      </div>
      {branchRepo && !cluster && (() => {
        // An immediately-invoked arrow: a place for ``const`` inside JSX.
        const repo = git.state?.repos.find((r) => r.repo === branchRepo);
        return repo ? (
          <RepoVersionPanel
            repo={repo}
            busy={git.busy}
            drawing={drawing}
            error={git.error}
            onClose={() => setBranchRepo(null)}
            onSwitch={(b, views) => void git.switchTo(b, repo.repo, { views })}
            onShow={(view, b) => void git.show(view, b, repo.repo)}
            onPull={() => void git.pull(repo.repo)}
          />
        ) : null;
      })()}
      {cluster && (
        <ClusterPanel
          projectId={projectId}
          view={shownView ?? view}
          cluster={cluster}
          onClose={() => setPicked(null)}
          onPickCluster={pick}
        />
      )}
    </div>
    </div>
  );
}

export function ArchitectureMap({ projectId }: { projectId: string }) {
  return (
    <ReactFlowProvider>
      <MapInner projectId={projectId} />
    </ReactFlowProvider>
  );
}

/** Graph tab: the architecture by default, the symbol explorer on demand. */
export function GraphTab({ projectId }: { projectId: string }) {
  const [mode, setMode] = useState<'architecture' | 'symbols'>('architecture');
  return (
    <div className="space-y-3">
      <div className="inline-flex p-0.5 rounded-full border border-brand-border bg-brand-panel">
        {(['architecture', 'symbols'] as const).map((m) => (
          <Button
            key={m}
            size="sm"
            variant={mode === m ? 'primary' : 'ghost'}
            onClick={() => setMode(m)}
          >
            {m === 'architecture' ? 'Architecture' : 'Symbols'}
          </Button>
        ))}
      </div>
      {mode === 'architecture' ? <ArchitectureMap projectId={projectId} /> : <GraphView projectId={projectId} />}
    </div>
  );
}
