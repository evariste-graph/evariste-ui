/**
 * Right-hand detail for a stat, a symbol, or one edge.
 *
 * The graph stays put. This panel is what a click opens.
 */
import type { GraphEdge, GraphNode, ProjectGraph } from '../../api/types';
import { NodeInsight } from './NodeInsight';

const _REPO_COLORS = [
  '#8b7cff', '#4ade80', '#fbbf24', '#f87171', '#60a5fa', '#ff8acc',
];

export function repoColor(repo: string | null, allRepos: string[]): string {
  if (!repo) return '#8a8aa8';
  const idx = allRepos.indexOf(repo);
  if (idx >= 0 && idx < _REPO_COLORS.length) return _REPO_COLORS[idx];
  let h = 0;
  for (let i = 0; i < repo.length; i += 1) h = (h * 31 + repo.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360}, 65%, 65%)`;
}

export function sideOf(node: GraphNode): 'front' | 'back' {
  const repo = (node.repo ?? '').toLowerCase();
  if (repo.includes('front')) return 'front';
  if (repo.includes('back')) return 'back';
  return node.kind === 'endpoint' ? 'back' : 'front';
}

export type Detail =
  | { kind: 'nodes' }
  | { kind: 'edges' }
  | { kind: 'endpoints' }
  | { kind: 'cross' }
  | { kind: 'node'; id: string }
  | { kind: 'edge'; source: string; target: string; edgeKind: string };

export function GraphSide({
  projectId,
  graph,
  detail,
  repoOrder,
  onClose,
  onPickNode,
  onPickEdge,
}: {
  projectId: string;
  graph: ProjectGraph;
  detail: Detail;
  repoOrder: string[];
  onClose: () => void;
  onPickNode: (id: string) => void;
  onPickEdge: (edge: { source: string; target: string; edgeKind: string }) => void;
}) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const title = _title(detail);
  return (
    <aside className="w-80 flex-shrink-0 surface overflow-hidden flex flex-col" style={{ height: 'calc(100vh - 220px)', minHeight: 420 }}>
      <div className="h-10 px-3 flex items-center justify-between border-b border-brand-border">
        <h3 className="text-[12px] uppercase tracking-wider text-brand-mute">{title}</h3>
        <button type="button" onClick={onClose} className="text-brand-mute hover:text-brand-text text-[12px]">
          Close
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {detail.kind === 'node' && (
          <>
            <NodeBody node={byId.get(detail.id)} repoOrder={repoOrder} />
            <NodeInsight projectId={projectId} nodeId={detail.id} onPick={onPickNode} />
          </>
        )}
        {detail.kind === 'edge' && (
          <EdgeBody edge={detail} byId={byId} repoOrder={repoOrder} />
        )}
        {detail.kind === 'nodes' && (
          <NodeList nodes={graph.nodes} onPick={onPickNode} />
        )}
        {detail.kind === 'endpoints' && (
          <NodeList
            nodes={graph.nodes.filter((n) => n.kind === 'endpoint')}
            onPick={onPickNode}
          />
        )}
        {detail.kind === 'edges' && (
          <EdgeList edges={graph.edges} byId={byId} onPick={onPickEdge} />
        )}
        {detail.kind === 'cross' && (
          <EdgeList edges={crossEdges(graph)} byId={byId} onPick={onPickEdge} />
        )}
      </div>
    </aside>
  );
}

function NodeBody({ node, repoOrder }: { node: GraphNode | undefined; repoOrder: string[] }) {
  if (!node) return <p className="p-3 text-[12px] text-brand-mute">Missing from this graph.</p>;
  const color = repoColor(node.repo, repoOrder);
  const side = sideOf(node);
  return (
    <div className="p-3 space-y-2">
      <p className="text-[14px] text-brand-text font-medium break-all">{node.route ?? node.label}</p>
      <p className="inline-flex items-center gap-2 text-[11px] uppercase tracking-wider" style={{ color }}>
        <span className="w-2 h-2 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
        {side === 'front' ? 'Front' : 'Back'} · {node.kind}
      </p>
      {node.repo && <p className="text-[12px] font-mono" style={{ color }}>{node.repo}</p>}
      {node.file && (
        <p className="text-[11px] font-mono text-brand-mute break-all">
          {node.file}{node.line ? `:${node.line}` : ''}
        </p>
      )}
      <p className="text-[10px] font-mono text-brand-mute break-all">{node.id}</p>
    </div>
  );
}

function EdgeBody({
  edge,
  byId,
  repoOrder,
}: {
  edge: { source: string; target: string; edgeKind: string };
  byId: Map<string, GraphNode>;
  repoOrder: string[];
}) {
  const source = byId.get(edge.source);
  const target = byId.get(edge.target);
  return (
    <div className="p-3 space-y-3">
      <p className="text-[11px] uppercase tracking-wider text-brand-warning">{edge.edgeKind}</p>
      <End label="From" node={source} fallback={edge.source} repoOrder={repoOrder} />
      <End label="To" node={target} fallback={edge.target} repoOrder={repoOrder} />
    </div>
  );
}

function End({
  label,
  node,
  fallback,
  repoOrder,
}: {
  label: string;
  node: GraphNode | undefined;
  fallback: string;
  repoOrder: string[];
}) {
  const color = node ? repoColor(node.repo, repoOrder) : '#8a8aa8';
  const side = node ? sideOf(node) : null;
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-brand-mute">{label}</p>
      <p className="text-[13px] text-brand-text break-all">{node?.route ?? node?.label ?? fallback}</p>
      {node?.repo && (
        <p className="inline-flex items-center gap-1.5 text-[11px] font-mono" style={{ color }}>
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
          {side === 'front' ? 'Front' : 'Back'} · {node.repo}
        </p>
      )}
    </div>
  );
}

function NodeList({ nodes, onPick }: { nodes: GraphNode[]; onPick: (id: string) => void }) {
  const shown = [...nodes].sort((a, b) => (a.route ?? a.label).localeCompare(b.route ?? b.label));
  return (
    <ul>
      {shown.slice(0, 80).map((node) => (
        <li key={node.id}>
          <button
            type="button"
            onClick={() => onPick(node.id)}
            className="w-full text-left px-3 py-1.5 hover:bg-brand-panel-raised border-b border-brand-border"
          >
            <span className="block text-[12px] text-brand-text truncate">{node.route ?? node.label}</span>
            <span className="block text-[10px] text-brand-mute truncate">{node.kind} · {node.repo ?? ''}</span>
          </button>
        </li>
      ))}
      {shown.length > 80 && (
        <li className="px-3 py-2 text-[11px] text-brand-mute">+{shown.length - 80} more</li>
      )}
    </ul>
  );
}

function EdgeList({
  edges,
  byId,
  onPick,
}: {
  edges: GraphEdge[];
  byId: Map<string, GraphNode>;
  onPick: (edge: { source: string; target: string; edgeKind: string }) => void;
}) {
  return (
    <ul>
      {edges.slice(0, 80).map((edge, i) => {
        const source = byId.get(edge.source);
        const target = byId.get(edge.target);
        return (
          <li key={`${edge.source}-${edge.target}-${i}`}>
            <button
              type="button"
              onClick={() => onPick({ source: edge.source, target: edge.target, edgeKind: edge.kind })}
              className="w-full text-left px-3 py-1.5 hover:bg-brand-panel-raised border-b border-brand-border"
            >
              <span className="block text-[10px] uppercase tracking-wider text-brand-warning">{edge.kind}</span>
              <span className="block text-[12px] text-brand-text truncate">
                {source?.label ?? edge.source} → {target?.route ?? target?.label ?? edge.target}
              </span>
            </button>
          </li>
        );
      })}
      {edges.length > 80 && (
        <li className="px-3 py-2 text-[11px] text-brand-mute">+{edges.length - 80} more</li>
      )}
    </ul>
  );
}

function crossEdges(graph: ProjectGraph): GraphEdge[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  return graph.edges.filter((edge) => {
    if (edge.cross_repo) return true;
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    return !!(source?.repo && target?.repo && source.repo !== target.repo);
  });
}

function _title(detail: Detail): string {
  switch (detail.kind) {
    case 'nodes': return 'Nodes';
    case 'edges': return 'Edges';
    case 'endpoints': return 'Endpoints';
    case 'cross': return 'Cross-repo';
    case 'node': return 'Symbol';
    case 'edge': return 'Edge';
  }
}
