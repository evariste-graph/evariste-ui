/**
 * The focus view: one request in four fixed columns. Cards say what a
 * symbol is and where it lives; the route card carries its contract
 * (what FastAPI injects, the body, the response model, the tables it
 * reads or writes, and what the stack audit flags). Lines are labelled
 * with what they mean: ``fetch`` across the gap, ``injects`` for
 * dependencies, ``calls`` for the rest.
 */
import type { ReactNode } from 'react';
import { FlaskConical } from 'lucide-react';
import { Handle, Position, type Edge as RFEdge, type Node as RFNode, type NodeProps } from 'reactflow';

import type { GraphNode, NodeContract } from '../../api/types';
import { repoColor } from './GraphSide';
import { STORY_COLUMNS, type Story, type StoryColumn, type StoryEdgeKind } from './requestStory';

const COL_X: Record<StoryColumn, number> = { callers: 0, route: 300, runs: 700, touches: 1000 };
const CARD_W = 236;
const ROUTE_W = 330;
const CARD_H = 50;
const GAP = 14;

const TITLES: Record<StoryColumn, [string, string]> = {
  callers: ['Who calls it', 'Frontend functions that fetch the route'],
  route: ['Endpoint', 'Contract, from the handler signature'],
  runs: ['What it runs', 'Functions the handler calls'],
  touches: ['What it touches', 'One call further'],
};
const SYMBOL_TITLES: Record<StoryColumn, [string, string]> = {
  callers: ['Who calls it', 'Functions that call this symbol'],
  route: ['Symbol', 'No route reaches it within three calls'],
  runs: ['What it calls', 'Its direct callees'],
  touches: ['One hop further', 'Callees of those'],
};

const BREAK_TEXT: Record<string, string> = {
  no_frontend_caller: 'No frontend function fetches this route',
  mutation_reaches_no_model: 'Writes nothing to the database',
  get_writes: 'A GET that writes to the database',
};

const EDGE_TONE: Record<StoryEdgeKind, string> = {
  fetch: '#e8c56b',
  calls: '#a78bfa',
  injects: '#5eead4',
};

type CardData = {
  node: GraphNode;
  color: string;
  live: boolean;
  picked: boolean;
};
type RouteData = CardData & { contract: NodeContract | null; loading: boolean };
type HeadData = { title: string; hint: string; width: number };
type TestsData = { tests: GraphNode[] };
type EmptyData = { text: string; danger: boolean };

export const storyNodeTypes = {
  storyCard: StoryCard,
  storyRoute: RouteCard,
  storyHead: ColumnHead,
  storyTests: TestsChip,
  storyEmpty: EmptyNote,
};

/** Route card height grows with the contract lines it shows. */
function routeHeight(contract: NodeContract | null): number {
  if (!contract) return 64;
  let lines = 0;
  if (contract.injected.length) lines += 1;
  if (contract.body) lines += 2;
  if (contract.returns) lines += 2;
  if (Object.keys(contract.models).length) lines += 1;
  lines += contract.breaks.length;
  return 64 + lines * 17;
}

export function storyFlow(
  story: Story,
  opts: {
    contract: NodeContract | null;
    loading: boolean;
    repoOrder: string[];
    active: Set<string>;
    picked: string;
  },
): { nodes: RFNode[]; edges: RFEdge[] } {
  const { contract, repoOrder, active } = opts;
  const routed = story.routes.length > 0;
  const titles = routed ? TITLES : SYMBOL_TITLES;
  const nodes: RFNode[] = [];
  const heights = (col: StoryColumn) => story.columns[col].map((n) => (
    col === 'route' && n.kind === 'endpoint' ? routeHeight(contract) : CARD_H
  ));

  // Each column is centred on y = 0, so a short column sits level
  // with the middle of a long one.
  let top = 0;
  for (const col of STORY_COLUMNS) {
    const hs = heights(col);
    const total = hs.reduce((s, h) => s + h + GAP, -GAP);
    let y = -Math.max(total, CARD_H) / 2;
    top = Math.min(top, y);
    story.columns[col].forEach((n, i) => {
      const card: CardData = {
        node: n,
        color: repoColor(n.repo, repoOrder),
        live: active.has(n.id),
        picked: n.id === opts.picked,
      };
      const route = col === 'route' && n.kind === 'endpoint';
      nodes.push({
        id: n.id,
        type: route ? 'storyRoute' : 'storyCard',
        position: { x: COL_X[col], y },
        zIndex: 2,
        data: route ? ({ ...card, contract, loading: opts.loading } satisfies RouteData) : card,
        style: { width: route ? ROUTE_W : CARD_W, padding: 0, border: 'none', background: 'transparent' },
      });
      y += hs[i] + GAP;
    });
    if (story.columns[col].length === 0) {
      const danger = col === 'callers' && !!contract?.breaks.includes('no_frontend_caller');
      nodes.push({
        id: `empty:${col}`,
        type: 'storyEmpty',
        position: { x: COL_X[col], y: -12 },
        selectable: false,
        data: {
          text: col === 'callers' ? 'No caller found' : col === 'runs' ? 'Calls nothing in the scan' : 'Nothing further',
          danger,
        } satisfies EmptyData,
      });
    }
  }
  for (const col of STORY_COLUMNS) {
    const [title, hint] = titles[col];
    nodes.push({
      id: `head:${col}`,
      type: 'storyHead',
      position: { x: COL_X[col], y: top - 58 },
      selectable: false,
      draggable: false,
      data: { title, hint, width: col === 'route' ? ROUTE_W : CARD_W } satisfies HeadData,
    });
  }
  if (story.tests.length > 0) {
    const bottom = heights('route').reduce((s, h) => s + h + GAP, 0) / 2;
    nodes.push({
      id: 'story:tests',
      type: 'storyTests',
      position: { x: COL_X.route, y: bottom + 8 },
      data: { tests: story.tests } satisfies TestsData,
    });
  }

  const writes = new Set(contract?.breaks.includes('get_writes') ? contract.db_path : []);
  const edges: RFEdge[] = story.edges.map((e) => {
    const live = active.has(e.source) || active.has(e.target);
    const broken = writes.has(e.target);
    const stroke = live ? '#b8a6ff' : broken ? '#f87171' : EDGE_TONE[e.kind];
    return {
      id: `${e.source}->${e.target}`,
      source: e.source,
      target: e.target,
      sourceHandle: 'out',
      targetHandle: 'in',
      type: 'default',
      label: broken ? 'writes on GET' : e.kind,
      labelStyle: { fontSize: 10, fill: broken ? '#fca5a5' : '#9ca3af' },
      labelBgStyle: { fill: '#0b0b14', fillOpacity: 0.9 },
      labelBgPadding: [4, 2] as [number, number],
      labelBgBorderRadius: 3,
      animated: live || e.kind === 'fetch',
      data: { kind: e.kind === 'fetch' ? 'calls_http' : 'call' },
      style: { stroke, strokeWidth: live ? 2.4 : 1.6 },
    };
  });
  return { nodes, edges };
}

function shortRepo(repo: string | null | undefined): string {
  return repo ? repo.split('/').pop() ?? repo : '';
}

function where(n: GraphNode): string {
  const file = n.file ? n.file.split('/').pop() : '';
  return [shortRepo(n.repo), file && n.line ? `${file}:${n.line}` : file].filter(Boolean).join(' · ');
}

function frame(data: CardData): string {
  if (data.live) return 'border-brand-violet shadow-[0_0_16px_rgba(167,139,250,.55)]';
  if (data.picked) return 'border-brand-text/60';
  return 'border-brand-border hover:border-brand-mute';
}

function StoryCard({ data }: NodeProps<CardData>) {
  const n = data.node;
  return (
    <div
      className={`rounded-md border bg-brand-panel px-2.5 py-1.5 cursor-pointer transition-all duration-500 ease-out ${frame(data)}`}
      style={{ height: CARD_H, scale: data.live ? '1.06' : '1' }}
      title={n.id}
    >
      <Handle id="in" type="target" position={Position.Left} style={{ opacity: 0 }} />
      <Handle id="out" type="source" position={Position.Right} style={{ opacity: 0 }} />
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: data.color }} />
        <span className={`truncate text-[12px] font-medium ${data.live ? 'text-brand-violet' : 'text-brand-text'}`}>
          {n.label}
        </span>
        {n.kind !== 'function' && (
          <span className="ml-auto text-[9.5px] uppercase tracking-wide text-brand-mute flex-shrink-0">{n.kind}</span>
        )}
      </div>
      <p className="mt-0.5 truncate text-[10.5px] text-brand-mute">{where(n)}</p>
    </div>
  );
}

function RouteCard({ data }: NodeProps<RouteData>) {
  const n = data.node;
  const [verb, ...rest] = (n.route ?? n.label).split(' ');
  const c = data.contract;
  const models = Object.entries(c?.models ?? {});
  return (
    <div
      className={`rounded-lg border bg-brand-panel px-3 py-2 cursor-pointer ${frame(data)}`}
      style={{ minHeight: routeHeight(c) }}
      title={n.id}
    >
      <Handle id="in" type="target" position={Position.Left} style={{ opacity: 0 }} />
      <Handle id="out" type="source" position={Position.Right} style={{ opacity: 0 }} />
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-[10px] font-semibold tracking-wide text-[#e8c56b] flex-shrink-0">{verb}</span>
        <span className="truncate font-mono text-[12px] text-brand-text">{rest.join(' ')}</span>
      </div>
      <p className="mt-0.5 truncate text-[10.5px] text-brand-mute">
        {n.label} · {where(n)}
      </p>
      {data.loading && !c && <p className="mt-1.5 text-[10.5px] text-brand-mute">Reading the contract…</p>}
      {c && (
        <div className="mt-1.5 space-y-0.5 text-[10.5px] leading-[16px]">
          {c.injected.length > 0 && (
            <Row label="Injects" tone="text-[#5eead4]">
              {c.injected.map((d) => d.provider ?? d.name).join(', ')}
            </Row>
          )}
          {c.body && <Model label="Body" model={c.body} />}
          {c.returns && <Model label="Returns" model={c.returns} />}
          {models.length > 0 && (
            <Row label="Tables" tone="text-brand-text">
              {models.map(([m, op]) => `${m} (${op})`).join(', ')}
            </Row>
          )}
          {c.breaks.map((b) => (
            <p key={b} className="text-[#f87171] truncate">⚠ {BREAK_TEXT[b] ?? b}</p>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ label, tone, children }: { label: string; tone: string; children: ReactNode }) {
  return (
    <p className="flex gap-2 min-w-0">
      <span className="w-12 flex-shrink-0 text-brand-mute">{label}</span>
      <span className={`truncate ${tone}`}>{children}</span>
    </p>
  );
}

function Model({ label, model }: { label: string; model: { model: string; fields: string[] } }) {
  return (
    <>
      <Row label={label} tone="text-brand-text font-medium">{model.model}</Row>
      <p className="pl-14 truncate text-brand-mute" title={model.fields.join(', ')}>
        {model.fields.length ? model.fields.join(', ') : 'no fields read'}
      </p>
    </>
  );
}

function ColumnHead({ data }: NodeProps<HeadData>) {
  return (
    <div className="pointer-events-none" style={{ width: data.width }}>
      <p className="text-[12px] font-semibold text-brand-text">{data.title}</p>
      <p className="text-[10.5px] text-brand-mute">{data.hint}</p>
    </div>
  );
}

function TestsChip({ data }: NodeProps<TestsData>) {
  const n = data.tests.length;
  return (
    <div
      className="inline-flex items-center gap-1.5 h-6 px-2 rounded-full border border-brand-border bg-brand-panel text-[11px] text-brand-mute hover:text-brand-text cursor-pointer"
      title={data.tests.map((t) => t.label).join('\n')}
    >
      <FlaskConical size={12} />
      {n} {n === 1 ? 'test covers' : 'tests cover'} this
    </div>
  );
}

function EmptyNote({ data }: NodeProps<EmptyData>) {
  return (
    <p className={`pointer-events-none text-[11px] ${data.danger ? 'text-[#f87171]' : 'text-brand-mute'}`} style={{ width: CARD_W }}>
      {data.text}
    </p>
  );
}
