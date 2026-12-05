/**
 * Conceptual Knowledge Graph viewer (tab next to Matrix in ArchitectureMap).
 *
 * Visualizes Évariste's 2-tier retrieval topology:
 *   Prompt ─► Knowledge Graph (Concepts: Domain, Feature, Invariant, Intent, Doc)
 *          ─► Code Graph & AST Nodes (exact file, line range, ast_kind, ast_path, byte offsets)
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Braces,
  Compass,
  Cpu,
  Layers,
  Network,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

import {
  useApi,
  type KnowledgeCodeNode,
  type KnowledgeConcept,
  type KnowledgeFactEdge,
  type KnowledgeGraphView as KnowledgeGraphPayload,
} from '../../api/client';
import { EmptyState } from '../../ui/EmptyState';
import { NodeInsight } from './NodeInsight';

type KindFilter = 'all' | 'domain' | 'feature' | 'invariant' | 'intent' | 'doc';

const KIND_META: Record<string, { label: string; color: string; bg: string }> = {
  domain:    { label: 'Domain',    color: '#8b7cff', bg: '#8b7cff1f' },
  feature:   { label: 'Feature',   color: '#60a5fa', bg: '#60a5fa1f' },
  invariant: { label: 'Invariant', color: '#fbbf24', bg: '#fbbf241f' },
  intent:    { label: 'Intent',    color: '#f472b6', bg: '#f472b61f' },
  doc:       { label: 'Doc',       color: '#2dd4bf', bg: '#2dd4bf1f' },
};

const REL_COLOR: Record<string, string> = {
  implements:     '#8b7cff',
  touches:        '#60a5fa',
  constrained_by: '#fbbf24',
  verified_by:    '#34d399',
  learned_from:   '#f472b6',
  documents:      '#2dd4bf',
  relates_to:     '#64748b',
};

const STOP = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'for', 'in', 'on', 'is', 'are',
  'be', 'this', 'that', 'it', 'with', 'by', 'as', 'from', 'how', 'what', 'where',
]);

function tokenizePrompt(text: string): string[] {
  const parts = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return Array.from(new Set(parts.filter((p) => p.length >= 2 && !STOP.has(p))));
}

function shortFile(file: string | null): string {
  if (!file) return '';
  const norm = file.replace(/\\/g, '/');
  const segs = norm.split('/');
  return segs.length > 3 ? `…/${segs.slice(-3).join('/')}` : norm;
}

function kindIcon(kind: string) {
  switch (kind) {
    case 'domain': return <Compass size={12} />;
    case 'feature': return <Layers size={12} />;
    case 'invariant': return <ShieldCheck size={12} />;
    case 'intent': return <Sparkles size={12} />;
    case 'doc': return <BookOpen size={12} />;
    default: return <Network size={12} />;
  }
}

export function KnowledgeGraphView({
  projectId,
  version,
}: {
  projectId: string;
  version?: string | null;
}) {
  const api = useApi();
  const [data, setData] = useState<KnowledgeGraphPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [prompt, setPrompt] = useState('');
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [selectedCodeId, setSelectedCodeId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await api.getProjectKnowledge(projectId);
      setData(next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const codeById = useMemo(() => {
    const map = new Map<string, KnowledgeCodeNode>();
    for (const n of data?.code_nodes ?? []) map.set(n.id, n);
    return map;
  }, [data]);

  const conceptById = useMemo(() => {
    const map = new Map<string, KnowledgeConcept>();
    for (const c of data?.concepts ?? []) map.set(c.id, c);
    return map;
  }, [data]);

  const edgesByConcept = useMemo(() => {
    const map = new Map<string, KnowledgeFactEdge[]>();
    for (const e of data?.edges ?? []) {
      const list = map.get(e.source) ?? [];
      list.push(e);
      map.set(e.source, list);
    }
    return map;
  }, [data]);

  const promptTokens = useMemo(() => tokenizePrompt(prompt), [prompt]);

  // Simulate Prompt -> Knowledge Graph activation -> Code/AST Node projection
  const { conceptScores, activatedCodeScores } = useMemo(() => {
    const cScores = new Map<string, number>();
    const codeScores = new Map<string, number>();
    if (!data || promptTokens.length === 0) {
      return { conceptScores: cScores, activatedCodeScores: codeScores };
    }
    for (const c of data.concepts) {
      const nameLow = c.name.toLowerCase();
      const sumLow = c.summary.toLowerCase();
      const kwLow = c.keywords.map((k) => k.toLowerCase());
      let sc = 0;
      for (const tok of promptTokens) {
        if (nameLow.includes(tok)) sc += 3.0;
        else if (kwLow.some((k) => k === tok || k.startsWith(tok))) sc += 2.0;
        else if (sumLow.includes(tok)) sc += 1.0;
      }
      if (sc > 0) {
        const weighted = sc * (c.weight || 1);
        cScores.set(c.id, weighted);
        for (const e of edgesByConcept.get(c.id) ?? []) {
          if (e.relation !== 'relates_to') {
            codeScores.set(e.target, (codeScores.get(e.target) ?? 0) + weighted * e.weight);
          }
        }
      }
    }
    return { conceptScores: cScores, activatedCodeScores: codeScores };
  }, [data, promptTokens, edgesByConcept]);

  const visibleConcepts = useMemo(() => {
    if (!data) return [];
    let list = data.concepts.filter((c) => kindFilter === 'all' || c.kind === kindFilter);
    if (promptTokens.length > 0) {
      const matched = list.filter((c) => conceptScores.has(c.id));
      if (matched.length > 0) {
        list = [...matched].sort((a, b) => (conceptScores.get(b.id) ?? 0) - (conceptScores.get(a.id) ?? 0));
      }
    }
    return list.slice(0, 28);
  }, [data, kindFilter, promptTokens, conceptScores]);

  // Pick visible Code/AST nodes linked to the selected concept (or top visible concepts)
  const { visibleCodeNodes, visibleEdges, conceptRelEdges } = useMemo(() => {
    const conceptIdSet = new Set(visibleConcepts.map((c) => c.id));
    const focusConcepts = selectedConceptId && conceptIdSet.has(selectedConceptId)
      ? [selectedConceptId]
      : visibleConcepts.slice(0, promptTokens.length > 0 ? 8 : 6).map((c) => c.id);
    const focusSet = new Set(focusConcepts);

    const codeEdges: KnowledgeFactEdge[] = [];
    const relEdges: KnowledgeFactEdge[] = [];
    const codeScore = new Map<string, number>();

    for (const cid of conceptIdSet) {
      for (const e of edgesByConcept.get(cid) ?? []) {
        if (e.relation === 'relates_to') {
          if (conceptIdSet.has(e.target)) relEdges.push(e);
        } else if (focusSet.has(cid) && codeById.has(e.target)) {
          codeEdges.push(e);
          const bonus = activatedCodeScores.get(e.target) ?? 0;
          codeScore.set(e.target, (codeScore.get(e.target) ?? 0) + e.weight + bonus);
        }
      }
    }

    const sortedCodeIds = Array.from(codeScore.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 26)
      .map(([id]) => id);
    const keptCode = new Set(sortedCodeIds);
    const nodes = sortedCodeIds
      .map((id) => codeById.get(id))
      .filter((n): n is KnowledgeCodeNode => n !== undefined);

    return {
      visibleCodeNodes: nodes,
      visibleEdges: codeEdges.filter((e) => keptCode.has(e.target)),
      conceptRelEdges: relEdges.slice(0, 32),
    };
  }, [visibleConcepts, selectedConceptId, promptTokens, edgesByConcept, codeById, activatedCodeScores]);

  // 2-tier SVG coordinate layout (Concepts on left, Code/AST Nodes on right)
  const layout = useMemo(() => {
    const padY = 26;
    const rowH = 54;
    const leftX = 36;
    const leftW = 280;
    const rightX = 480;
    const rightW = 330;

    const conceptPos = new Map<string, { x: number; y: number; w: number; h: number }>();
    visibleConcepts.forEach((c, i) => {
      conceptPos.set(c.id, { x: leftX, y: padY + i * rowH, w: leftW, h: 44 });
    });

    const codePos = new Map<string, { x: number; y: number; w: number; h: number }>();
    visibleCodeNodes.forEach((n, i) => {
      codePos.set(n.id, { x: rightX, y: padY + i * rowH, w: rightW, h: 44 });
    });

    const maxRows = Math.max(visibleConcepts.length, visibleCodeNodes.length, 6);
    return {
      width: rightX + rightW + 28,
      height: padY * 2 + maxRows * rowH,
      conceptPos,
      codePos,
    };
  }, [visibleConcepts, visibleCodeNodes]);

  const selectedConcept = selectedConceptId ? conceptById.get(selectedConceptId) ?? null : null;
  const selectedCode = selectedCodeId ? codeById.get(selectedCodeId) ?? null : null;

  const selectedConceptLinks = useMemo(() => {
    if (!selectedConceptId) return { code: [] as Array<{ edge: KnowledgeFactEdge; node: KnowledgeCodeNode }>, related: [] as Array<{ edge: KnowledgeFactEdge; concept: KnowledgeConcept }> };
    const edges = edgesByConcept.get(selectedConceptId) ?? [];
    const code: Array<{ edge: KnowledgeFactEdge; node: KnowledgeCodeNode }> = [];
    const related: Array<{ edge: KnowledgeFactEdge; concept: KnowledgeConcept }> = [];
    for (const e of edges) {
      if (e.relation === 'relates_to') {
        const c = conceptById.get(e.target);
        if (c) related.push({ edge: e, concept: c });
      } else {
        const n = codeById.get(e.target);
        if (n) code.push({ edge: e, node: n });
      }
    }
    return { code, related };
  }, [selectedConceptId, edgesByConcept, conceptById, codeById]);

  if (loading && !data) {
    return (
      <div className="h-full flex items-center justify-center text-[12px] text-brand-mute">
        Building the Knowledge Graph…
      </div>
    );
  }
  if (error && !data) {
    return <p className="p-4 text-[13px] text-brand-danger">{error}</p>;
  }
  if (!data || data.concepts.length === 0) {
    return (
      <div className="h-full flex items-center justify-center">
        <EmptyState
          icon={<Network size={18} />}
          title="No Knowledge Graph yet"
          description="Scan a repository to extract domain, feature, invariant, doc, and episodic intent concepts linked to AST-addressed symbols."
        />
      </div>
    );
  }

  const activeFocus = hoveredId ?? selectedConceptId ?? selectedCodeId;

  return (
    <div className="h-full flex flex-col bg-brand-ink/40">
      {/* Header bar: prompt simulator + kind filter chips + stats */}
      <div className="px-3 py-2 border-b border-brand-border bg-brand-panel/70 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-[360px]">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-brand-mute pointer-events-none" />
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Simulate prompt → Knowledge Graph → AST nodes…"
            className="w-full h-7 pl-8 pr-7 rounded-full border border-brand-border bg-brand-ink/80 text-[12px] text-brand-text placeholder:text-brand-mute/70 focus:outline-none focus:border-brand-accent"
          />
          {prompt && (
            <button
              type="button"
              onClick={() => setPrompt('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-brand-mute hover:text-brand-text"
              aria-label="Clear prompt"
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(['all', 'domain', 'feature', 'invariant', 'intent', 'doc'] as const).map((k) => {
            const count = k === 'all' ? data.stats.concept_count : (data.stats.by_kind[k] ?? 0);
            if (k !== 'all' && count === 0) return null;
            const active = kindFilter === k;
            const meta = KIND_META[k];
            return (
              <button
                key={k}
                type="button"
                onClick={() => { setKindFilter(k); setSelectedConceptId(null); }}
                className={[
                  'inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full border text-[11px] transition-colors',
                  active
                    ? 'border-brand-accent/70 bg-brand-accent/15 text-brand-text'
                    : 'border-brand-border/70 bg-brand-ink/50 text-brand-mute hover:text-brand-text',
                ].join(' ')}
              >
                {meta && <span className="w-1.5 h-1.5 rounded-full" style={{ background: meta.color }} />}
                {k === 'all' ? 'All' : meta.label}
                <span className="text-[10px] opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex items-center gap-2.5 text-[11px] text-brand-mute">
          <span>
            <strong className="text-brand-text font-medium">{data.stats.concept_count}</strong> concepts ·{' '}
            <strong className="text-brand-text font-medium">{data.stats.code_node_count}</strong> code nodes
            {data.stats.ast_addressed_count > 0 && (
              <> · <span className="text-[#5eead4]">{data.stats.ast_addressed_count} AST-addressed</span></>
            )}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="text-brand-mute hover:text-brand-text"
            aria-label="Reload Knowledge Graph"
          >
            <RefreshCw size={12} />
          </button>
        </div>
      </div>

      {/* Main split: 2-tier SVG graph + right-hand inspector */}
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 overflow-auto relative">
          {/* Column labels & relation legend */}
          <div className="sticky top-0 z-10 px-4 py-1.5 bg-brand-ink/85 backdrop-blur border-b border-brand-border/50 flex items-center justify-between text-[10.5px] uppercase tracking-[0.14em] text-brand-mute">
            <div className="flex items-center gap-6">
              <span className="text-brand-text">1. Knowledge Graph Concepts ({visibleConcepts.length})</span>
              <span>→</span>
              <span className="text-brand-text">2. Code Graph &amp; AST Nodes ({visibleCodeNodes.length})</span>
            </div>
            <div className="hidden lg:flex items-center gap-2.5 normal-case tracking-normal text-[10.5px]">
              {(['implements', 'touches', 'constrained_by', 'verified_by', 'learned_from'] as const).map((r) => (
                <span key={r} className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-[2px]" style={{ background: REL_COLOR[r] }} />
                  {r.replace('_', ' ')}
                </span>
              ))}
            </div>
          </div>

          <svg
            width={layout.width}
            height={layout.height}
            className="block select-none"
          >
            {/* Concept <-> Concept relates_to arcs on the left margin */}
            {conceptRelEdges.map((e, i) => {
              const a = layout.conceptPos.get(e.source);
              const b = layout.conceptPos.get(e.target);
              if (!a || !b) return null;
              const y1 = a.y + a.h / 2;
              const y2 = b.y + b.h / 2;
              const ctrlX = Math.max(4, a.x - 24 - Math.min(20, Math.abs(y2 - y1) * 0.08));
              const lit = activeFocus === e.source || activeFocus === e.target;
              return (
                <path
                  key={`rel-${i}`}
                  d={`M ${a.x} ${y1} Q ${ctrlX} ${(y1 + y2) / 2} ${b.x} ${y2}`}
                  fill="none"
                  stroke={REL_COLOR.relates_to}
                  strokeWidth={lit ? 1.8 : 1}
                  strokeDasharray="3 3"
                  opacity={activeFocus ? (lit ? 0.85 : 0.12) : 0.35}
                />
              );
            })}

            {/* Concept -> Code/AST Node edges */}
            {visibleEdges.map((e, i) => {
              const a = layout.conceptPos.get(e.source);
              const b = layout.codePos.get(e.target);
              if (!a || !b) return null;
              const x1 = a.x + a.w;
              const y1 = a.y + a.h / 2;
              const x2 = b.x;
              const y2 = b.y + b.h / 2;
              const mx = (x1 + x2) / 2;
              const color = REL_COLOR[e.relation] ?? '#94a3b8';
              const lit = activeFocus === e.source || activeFocus === e.target || conceptScores.has(e.source);
              const opacity = activeFocus || promptTokens.length > 0 ? (lit ? 0.9 : 0.12) : 0.45;
              return (
                <path
                  key={`fact-${i}`}
                  d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={color}
                  strokeWidth={lit ? 2 : 1.25}
                  opacity={opacity}
                />
              );
            })}

            {/* Tier 1: Concept Nodes */}
            {visibleConcepts.map((c) => {
              const pos = layout.conceptPos.get(c.id);
              if (!pos) return null;
              const meta = KIND_META[c.kind] ?? { label: c.kind, color: '#94a3b8', bg: '#94a3b81f' };
              const isSelected = selectedConceptId === c.id;
              const isMatched = conceptScores.has(c.id);
              const dimmed = activeFocus !== null && activeFocus !== c.id
                && !visibleEdges.some((e) => e.source === c.id && e.target === activeFocus);

              return (
                <g
                  key={c.id}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={() => {
                    setSelectedConceptId(isSelected ? null : c.id);
                    setSelectedCodeId(null);
                  }}
                  onMouseEnter={() => setHoveredId(c.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className="cursor-pointer"
                  opacity={dimmed ? 0.4 : 1}
                >
                  <rect
                    width={pos.w}
                    height={pos.h}
                    rx={8}
                    fill={isSelected || isMatched ? meta.bg : '#131622'}
                    stroke={isSelected || isMatched ? meta.color : '#262b3d'}
                    strokeWidth={isSelected || isMatched ? 1.8 : 1}
                  />
                  <rect width={4} height={pos.h} rx={2} fill={meta.color} />
                  <text x={14} y={18} fill="#e6eaf2" fontSize={12} fontWeight={600}>
                    {c.name.length > 30 ? `${c.name.slice(0, 29)}…` : c.name}
                  </text>
                  <text x={14} y={34} fill="#8a93a6" fontSize={10.5}>
                    {meta.label} · {c.node_count} sym{c.repo ? ` · ${c.repo.split('/').pop()}` : ''}
                  </text>
                  {isMatched && (
                    <circle cx={pos.w - 14} cy={pos.h / 2} r={4} fill={meta.color} />
                  )}
                </g>
              );
            })}

            {/* Tier 2: Code / AST Nodes */}
            {visibleCodeNodes.map((n) => {
              const pos = layout.codePos.get(n.id);
              if (!pos) return null;
              const isSelected = selectedCodeId === n.id;
              const isActivated = activatedCodeScores.has(n.id);
              const linkedToFocus = activeFocus !== null && visibleEdges.some(
                (e) => e.target === n.id && e.source === activeFocus,
              );
              const dimmed = activeFocus !== null && activeFocus !== n.id && !linkedToFocus;
              const accent = n.kind === 'endpoint' ? '#8b7cff' : n.kind === 'class' ? '#f472b6' : '#2dd4bf';

              return (
                <g
                  key={n.id}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={() => {
                    setSelectedCodeId(isSelected ? null : n.id);
                  }}
                  onMouseEnter={() => setHoveredId(n.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className="cursor-pointer"
                  opacity={dimmed ? 0.38 : 1}
                >
                  <rect
                    width={pos.w}
                    height={pos.h}
                    rx={8}
                    fill={isSelected || isActivated ? '#1a2033' : '#111420'}
                    stroke={isSelected || isActivated ? accent : '#262b3d'}
                    strokeWidth={isSelected || isActivated ? 1.8 : 1}
                  />
                  <text x={12} y={18} fill="#e6eaf2" fontSize={11.5} fontWeight={600} fontFamily="monospace">
                    {(n.route ?? n.label).length > 36 ? `${(n.route ?? n.label).slice(0, 35)}…` : (n.route ?? n.label)}
                  </text>
                  <text x={12} y={34} fill="#8a93a6" fontSize={10} fontFamily="monospace">
                    {n.ast_kind ? `${n.ast_kind}` : n.kind}
                    {n.line ? ` · L${n.line}${n.end_line && n.end_line !== n.line ? `–${n.end_line}` : ''}` : ''}
                    {n.start_byte !== null && n.end_byte !== null ? ` · ${n.start_byte}..${n.end_byte}B` : ''}
                  </text>
                  <circle cx={pos.w - 14} cy={14} r={3.5} fill={accent} />
                </g>
              );
            })}
          </svg>
        </div>

        {/* Right-hand Inspector Drawer */}
        {(selectedConcept || selectedCode) && (
          <aside className="w-[340px] shrink-0 border-l border-brand-border bg-brand-panel/90 overflow-y-auto p-3.5 space-y-3">
            {selectedCode ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-[0.16em] text-[#5eead4] flex items-center gap-1">
                      <Cpu size={11} /> AST-Addressed Code Node
                    </div>
                    <h3 className="text-[13.5px] font-semibold text-brand-text font-mono truncate mt-0.5">
                      {selectedCode.label}
                    </h3>
                    {selectedCode.route && (
                      <div className="text-[11.5px] text-brand-accent font-mono mt-0.5">{selectedCode.route}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedCodeId(null)}
                    className="text-brand-mute hover:text-brand-text"
                    aria-label="Close code inspector"
                  >
                    <X size={14} />
                  </button>
                </div>

                {/* Exact AST address card */}
                <div className="rounded-lg border border-brand-border bg-brand-ink/70 p-2.5 space-y-1.5 text-[11px] font-mono">
                  <div className="flex items-center justify-between text-brand-mute">
                    <span>AST Kind</span>
                    <span className="text-brand-text">{selectedCode.ast_kind ?? selectedCode.kind}</span>
                  </div>
                  {selectedCode.ast_path && (
                    <div className="text-brand-mute">
                      <div>AST Path</div>
                      <div className="text-[#5eead4] break-all mt-0.5">{selectedCode.ast_path}</div>
                    </div>
                  )}
                  {selectedCode.file && (
                    <div className="flex items-center justify-between gap-2 text-brand-mute">
                      <span>Location</span>
                      <span className="text-brand-text truncate" title={selectedCode.file}>
                        {shortFile(selectedCode.file)}:{selectedCode.line ?? 1}
                        {selectedCode.end_line ? `–${selectedCode.end_line}` : ''}
                      </span>
                    </div>
                  )}
                  {selectedCode.start_byte !== null && selectedCode.end_byte !== null && (
                    <div className="flex items-center justify-between text-brand-mute">
                      <span>Byte Span</span>
                      <span className="text-brand-text">
                        {selectedCode.start_byte}..{selectedCode.end_byte} ({selectedCode.end_byte - selectedCode.start_byte} B)
                      </span>
                    </div>
                  )}
                </div>

                {/* Live NodeInsight from backend /user/projects/{id}/node */}
                <div className="pt-1 border-t border-brand-border/60">
                  <NodeInsight
                    projectId={projectId}
                    nodeId={selectedCode.id}
                    onPick={(nid) => {
                      if (codeById.has(nid)) setSelectedCodeId(nid);
                    }}
                  />
                </div>
              </>
            ) : selectedConcept ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div
                      className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.16em]"
                      style={{ color: KIND_META[selectedConcept.kind]?.color ?? '#94a3b8' }}
                    >
                      {kindIcon(selectedConcept.kind)}
                      {KIND_META[selectedConcept.kind]?.label ?? selectedConcept.kind} · {selectedConcept.source}
                    </div>
                    <h3 className="text-[14px] font-semibold text-brand-text mt-0.5">{selectedConcept.name}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedConceptId(null)}
                    className="text-brand-mute hover:text-brand-text"
                    aria-label="Close concept inspector"
                  >
                    <X size={14} />
                  </button>
                </div>

                {selectedConcept.summary && (
                  <p className="text-[12px] text-brand-mute leading-relaxed">{selectedConcept.summary}</p>
                )}

                {selectedConcept.keywords.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {selectedConcept.keywords.slice(0, 12).map((kw) => (
                      <span
                        key={kw}
                        className="px-2 py-0.5 rounded-full border border-brand-border bg-brand-ink/70 text-[10.5px] text-brand-mute font-mono"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                )}

                {/* Linked Code / AST nodes */}
                <div className="space-y-1.5 pt-2 border-t border-brand-border/60">
                  <div className="text-[10.5px] uppercase tracking-[0.14em] text-brand-mute flex items-center gap-1.5">
                    <Braces size={11} /> Linked Code &amp; AST Nodes ({selectedConceptLinks.code.length})
                  </div>
                  <div className="space-y-1">
                    {selectedConceptLinks.code.map(({ edge, node }) => (
                      <button
                        key={`${edge.relation}-${node.id}`}
                        type="button"
                        onClick={() => setSelectedCodeId(node.id)}
                        className="w-full text-left p-2 rounded-lg border border-brand-border/70 bg-brand-ink/60 hover:border-brand-accent/60 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-mono text-brand-text truncate">{node.route ?? node.label}</span>
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded-full shrink-0"
                            style={{
                              color: REL_COLOR[edge.relation] ?? '#94a3b8',
                              background: `${REL_COLOR[edge.relation] ?? '#94a3b8'}22`,
                            }}
                          >
                            {edge.relation}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-brand-mute font-mono mt-0.5 truncate">
                          {node.ast_kind ?? node.kind}
                          {node.file ? ` · ${shortFile(node.file)}:${node.line ?? 1}` : ''}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Related Concepts */}
                {selectedConceptLinks.related.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-brand-border/60">
                    <div className="text-[10.5px] uppercase tracking-[0.14em] text-brand-mute">
                      Related Concepts ({selectedConceptLinks.related.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedConceptLinks.related.map(({ edge, concept }) => (
                        <button
                          key={concept.id}
                          type="button"
                          onClick={() => setSelectedConceptId(concept.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-brand-border bg-brand-ink/60 hover:border-brand-accent text-[11px] text-brand-text"
                          title={edge.evidence}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ background: KIND_META[concept.kind]?.color ?? '#94a3b8' }}
                          />
                          {concept.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </aside>
        )}
      </div>
    </div>
  );
}
