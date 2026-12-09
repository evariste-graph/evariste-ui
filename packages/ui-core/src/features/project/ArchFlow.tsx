/**
 * The project as flows: one bar per repo and layer (``frontend-mvp ·
 * Interface``), one band per pair of bars that talk, as thick as the
 * links between them. It stays a handful of bars whatever the size of
 * the repos, so it answers "how does the front reach the back" at a
 * glance. Hovering a bar keeps only its bands; hovering a band keeps
 * it and its two bars.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import type { ArchLayer, ArchitectureView } from '../../api/client';
import { repoColor } from './GraphSide';

const W = 1200;
const BAR_W = 14;
const GAP = 18;
const TOP = 36;
const HTTP = '#8b7cff';
const LABEL_H = 40;
// A dark outline drawn under the letters keeps labels legible over the bands.
const HALO = { stroke: '#08090a', strokeWidth: 4, paintOrder: 'stroke', strokeLinejoin: 'round' } as const;

type Bar = {
  id: string; repo: string | null; layer: ArchLayer; label: string; boxes: number;
  value: number; x: number; y: number; h: number; color: string;
};
type Band = { from: string; to: string; weight: number; http: boolean; sy: number; ty: number; w: number };

type Hover = { kind: 'bar' | 'band'; id: string };

// Every change of emphasis eases in over the same time, so hover and
// the agent's lighting fade rather than snap.
const SMOOTH = 'opacity .35s ease, stroke-opacity .35s ease, stroke .6s ease, fill .6s ease';
// Width of a bar's hover area: the bar plus its label.
const HIT_W = 190;
// The least time a bar stays lit after the agent moves on.
const HOLD_MS = 1800;

const shortRepo = (repo: string) => repo.split('/').pop() ?? repo;

/**
 * ``ids`` as it changes, except each id stays in for ``ms`` after it
 * last appeared. ``until`` maps an id to the time it may leave; a
 * timer sweeps the expired ones and stops once nothing is held.
 */
function useHeld(ids: Set<string>, ms = HOLD_MS): Set<string> {
  const [held, setHeld] = useState<Set<string>>(ids);
  const until = useRef(new Map<string, number>());
  useEffect(() => {
    const now = Date.now();
    for (const id of ids) until.current.set(id, now + ms);
    let timer: ReturnType<typeof setInterval> | undefined;
    const sweep = () => {
      const t = Date.now();
      for (const [id, end] of until.current) if (end <= t && !ids.has(id)) until.current.delete(id);
      const next = new Set(until.current.keys());
      // A new Set only when membership changed: no re-render per tick.
      setHeld((prev) => (prev.size === next.size && [...next].every((id) => prev.has(id)) ? prev : next));
      if (until.current.size === ids.size) clearInterval(timer);
    };
    sweep();
    if (until.current.size > ids.size) timer = setInterval(sweep, 200);
    return () => clearInterval(timer);
  }, [ids, ms]);
  return held;
}

/** What the agent is touching: boxes lit now, the ones upstream of
 *  them, and the colour of what is happening (edit, check, ...). */
export type MapWork = { lit: Set<string>; implied: Set<string>; color: string | null };

export function ArchFlow({ view, layers, repos, height, work }: {
  view: ArchitectureView;
  layers: ReadonlyArray<{ id: ArchLayer; title: string; color: string }>;
  repos: string[];
  height: number;
  work?: MapWork;
}) {
  const [hover, setHover] = useState<Hover | null>(null);

  const { bars, bands, tall, cellOf } = useMemo(() => {
    const cell = new Map<string, string>();
    const meta = new Map<string, { repo: string | null; layer: ArchLayer; label: string; boxes: number }>();
    for (const c of view.nodes) {
      const id = c.layer === 'data' && c.db ? `db:${c.db}` : `${c.repo ?? ''}|${c.layer}`;
      cell.set(c.id, id);
      const engine = c.db ? view.databases.find((d) => d.id === c.db)?.engine : null;
      const m = meta.get(id) ?? {
        repo: c.layer === 'data' && c.db ? null : c.repo, layer: c.layer,
        label: engine ?? (c.repo ? shortRepo(c.repo) : 'shared'), boxes: 0,
      };
      m.boxes += 1;
      meta.set(id, m);
    }
    const sums = new Map<string, { weight: number; http: boolean }>();
    const out = new Map<string, number>();
    const inn = new Map<string, number>();
    for (const e of view.edges) {
      const a = cell.get(e.source);
      const b = cell.get(e.target);
      if (!a || !b || a === b) continue;
      const key = `${a}\u0000${b}`;
      const s = sums.get(key) ?? { weight: 0, http: false };
      s.weight += e.weight;
      s.http ||= e.kind === 'http';
      sums.set(key, s);
      out.set(a, (out.get(a) ?? 0) + e.weight);
      inn.set(b, (inn.get(b) ?? 0) + e.weight);
    }

    const present = layers.filter((l) => [...meta.values()].some((m) => m.layer === l.id));
    const colX = (i: number) => 40 + (i * (W - 240)) / Math.max(1, present.length - 1);
    // Named repos first, alphabetically; the unnamed "shared" bucket last.
    const columns = present.map((l) => [...meta.entries()]
      .filter(([, m]) => m.layer === l.id)
      .sort(([, a], [, b]) => (a.repo === null ? 1 : 0) - (b.repo === null ? 1 : 0) || (a.repo ?? '').localeCompare(b.repo ?? '')));
    const value = (id: string) => Math.max(out.get(id) ?? 0, inn.get(id) ?? 0, 1);
    const usable = height - TOP - 24;
    const scale = Math.min(...columns.map((col) => {
      const total = col.reduce((s, [id]) => s + value(id), 0);
      return (usable - GAP * (col.length - 1)) / Math.max(total, 1);
    }));
    // A thin bar still takes room for its two lines of label.
    const slot = (id: string) => Math.max(Math.max(6, value(id) * scale), LABEL_H);

    const bars = new Map<string, Bar>();
    let bottom = 0;
    columns.forEach((col, i) => {
      const total = col.reduce((s, [id]) => s + slot(id), 0) + GAP * (col.length - 1);
      let y = TOP + Math.max(0, (usable - total) / 2);
      for (const [id, m] of col) {
        const h = Math.max(6, value(id) * scale);
        const layer = layers.find((l) => l.id === m.layer)!;
        bars.set(id, {
          id, ...m, value: value(id), x: colX(i), y, h,
          color: m.repo ? repoColor(m.repo, repos) : layer.color,
        });
        y += slot(id) + GAP;
      }
      bottom = Math.max(bottom, y);
    });

    // Bands leave a bar top to bottom in the order of their targets, so they don't cross at the bar.
    const outAt = new Map<string, number>();
    const inAt = new Map<string, number>();
    const bands: Band[] = [...sums.entries()]
      .map(([key, s]) => { const [from, to] = key.split('\u0000'); return { from, to, ...s }; })
      .sort((a, b) => (bars.get(a.to)?.y ?? 0) - (bars.get(b.to)?.y ?? 0))
      .map((b) => {
        const w = Math.max(1.5, b.weight * scale);
        const sy = (bars.get(b.from)?.y ?? 0) + (outAt.get(b.from) ?? 0) + w / 2;
        outAt.set(b.from, (outAt.get(b.from) ?? 0) + w);
        return { ...b, w, sy, ty: 0 };
      })
      .sort((a, b) => (bars.get(a.from)?.y ?? 0) - (bars.get(b.from)?.y ?? 0))
      .map((b) => {
        const ty = (bars.get(b.to)?.y ?? 0) + (inAt.get(b.to) ?? 0) + b.w / 2;
        inAt.set(b.to, (inAt.get(b.to) ?? 0) + b.w);
        return { ...b, ty };
      });
    return { bars: [...bars.values()], bands, tall: Math.max(height, bottom + 12), cellOf: cell };
  }, [view, layers, repos, height]);

  // A bar is lit when any box it holds is lit; ``upstream`` the same for implied boxes.
  const { rawLit, rawUp } = useMemo(() => {
    const rawLit = new Set<string>();
    const rawUp = new Set<string>();
    for (const id of work?.lit ?? []) { const b = cellOf.get(id); if (b) rawLit.add(b); }
    for (const id of work?.implied ?? []) { const b = cellOf.get(id); if (b && !rawLit.has(b)) rawUp.add(b); }
    return { rawLit, rawUp };
  }, [work, cellOf]);
  // The agent can touch several files a second; held for a moment, the
  // lit bars change at a pace the eye can follow instead of blinking.
  const litBars = useHeld(rawLit);
  const upBars = useHeld(rawUp);
  const workColor = work?.color ?? '#a78bfa';
  const near = (id: string) => litBars.has(id) || upBars.has(id);
  const hotBand = (b: Band) => (litBars.has(b.from) || litBars.has(b.to)) && near(b.from) && near(b.to);

  // Hover wins over the agent's lighting while the pointer is on the
  // chart. Leaving waits a beat, so crossing the gap between two bars
  // never flashes the whole chart back to normal in between.
  const leave = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(leave.current), []);
  const enter = (h: Hover) => {
    clearTimeout(leave.current);
    setHover(h);
  };
  const exit = () => {
    clearTimeout(leave.current);
    leave.current = setTimeout(() => setHover(null), 180);
  };
  const bandKey = (b: Band) => `${b.from}->${b.to}`;
  const bandOn = (b: Band) => hover?.kind === 'bar'
    ? b.from === hover.id || b.to === hover.id
    : hover?.kind === 'band' && bandKey(b) === hover.id;
  const barOn = (id: string) => hover?.kind === 'bar'
    ? id === hover.id || bands.some((x) => bandOn(x) && (x.from === id || x.to === id))
    : hover?.kind === 'band' && bands.some((x) => bandOn(x) && (x.from === id || x.to === id));
  // Three states, never mixed: something hovered, the agent at work, or rest.
  const mode: 'hover' | 'work' | 'rest' = hover ? 'hover' : litBars.size > 0 ? 'work' : 'rest';

  const columnsShown = [...new Set(bars.map((b) => b.layer))];

  return (
    <svg viewBox={`0 0 ${W} ${tall}`} className="w-full h-full" role="img" aria-label="Flows between repos and layers">
      {columnsShown.map((layer) => {
        const bar = bars.find((b) => b.layer === layer)!;
        const meta = layers.find((l) => l.id === layer)!;
        return (
          <text key={layer} x={bar.x + BAR_W / 2} y={18} textAnchor="middle"
                className="uppercase" fontSize={12.5} letterSpacing="0.14em" fontWeight={600} fill={meta.color}>
            {meta.title}
          </text>
        );
      })}
      {bands.map((b) => {
        const s = bars.find((x) => x.id === b.from)!;
        const t = bars.find((x) => x.id === b.to)!;
        const x1 = s.x + BAR_W;
        const x2 = t.x;
        const mid = (x1 + x2) / 2;
        const hot = hotBand(b);
        const d = `M${x1},${b.sy} C${mid},${b.sy} ${mid},${b.ty} ${x2},${b.ty}`;
        const opacity = mode === 'hover' ? (bandOn(b) ? 0.78 : 0.05)
          : mode === 'work' ? (hot ? 0.62 : 0.06)
          : 0.38;
        const tinted = mode === 'work' && hot;
        return (
          <g key={bandKey(b)}>
            <path
              d={d}
              fill="none"
              stroke={tinted ? workColor : b.http ? HTTP : s.color}
              strokeWidth={b.w}
              strokeOpacity={opacity}
              style={{ transition: SMOOTH, pointerEvents: 'stroke', cursor: 'default' }}
              onPointerEnter={() => enter({ kind: 'band', id: bandKey(b) })}
              onPointerLeave={exit}
            >
              <title>{`${s.label} ${s.layer} → ${t.label} ${t.layer}: ${b.weight} ${b.http ? 'incl. HTTP calls' : 'links'}`}</title>
            </path>
            {/* Particles travel along a band that carries the change. */}
            {tinted && [0, 1].map((i) => (
              <circle key={i} r={3.5} fill="#fff" style={{ filter: `drop-shadow(0 0 5px ${workColor})`, pointerEvents: 'none' }}>
                <animateMotion dur="2.6s" begin={`-${i * 1.3}s`} repeatCount="indefinite" path={d} />
              </circle>
            ))}
          </g>
        );
      })}
      {bars.map((b) => {
        const lit = litBars.has(b.id);
        const up = upBars.has(b.id);
        const on = mode === 'hover' ? barOn(b.id) : mode === 'work' ? lit || up : true;
        return (
          <g key={b.id} opacity={on ? 1 : 0.28} style={{ transition: SMOOTH }}>
            {/* One steady hit area over the bar and its two lines of
                label, so the pointer never falls through a gap. */}
            <rect x={b.x - 6} y={b.y - 4} width={HIT_W} height={Math.max(b.h, LABEL_H) + 8} fill="transparent"
                  onPointerEnter={() => enter({ kind: 'bar', id: b.id })} onPointerLeave={exit} />
            <rect x={b.x - 4} y={b.y - 4} width={BAR_W + 8} height={b.h + 8} rx={6} fill="none"
                  stroke={workColor} strokeWidth={2} pointerEvents="none"
                  style={{ transition: SMOOTH, opacity: lit ? 1 : 0, filter: `drop-shadow(0 0 8px ${workColor})` }} />
            <rect x={b.x} y={b.y} width={BAR_W} height={b.h} rx={3} pointerEvents="none"
                  fill={lit ? workColor : b.color} style={{ transition: SMOOTH }} />
            <text x={b.x + BAR_W + 8} y={b.y + 15} fontSize={14} fontWeight={500} {...HALO} pointerEvents="none"
                  className={lit ? undefined : 'fill-brand-text'} fill={lit ? workColor : undefined}>
              {b.label}
            </text>
            <text x={b.x + BAR_W + 8} y={b.y + 32} fontSize={12} {...HALO} pointerEvents="none" className="fill-brand-mute">
              {b.boxes} {b.boxes === 1 ? 'box' : 'boxes'} · {b.value} links
            </text>
          </g>
        );
      })}
    </svg>
  );
}
