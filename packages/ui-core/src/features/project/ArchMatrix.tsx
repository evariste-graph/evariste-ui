/**
 * The project as a dependency matrix: every box is a row and a column,
 * a filled cell means the row uses the column. Rows are grouped by repo
 * then layer, so the coloured squares on the diagonal are each repo
 * talking to itself and anything off them crosses repos. Unlike a
 * drawing, it never overlaps however many boxes there are.
 */
import { useMemo, useState } from 'react';

import type { ArchCluster, ArchEdge, ArchLayer, ArchitectureView } from '../../api/client';
import { repoColor } from './GraphSide';
import type { MapWork } from './ArchFlow';

const CELL = 16;
const LABEL_W = 250;
const HEAD_H = 150;
const KIND_COLOR: Record<ArchEdge['kind'], string> = {
  http: '#8b7cff', call: '#94a3b8', uses: '#f472b6', read: '#2dd4bf', write: '#fbbf24', fk: '#5eead4',
};

const shortRepo = (repo: string) => repo.split('/').pop() ?? repo;

export function ArchMatrix({ view, layers, repos, picked, onPick, work }: {
  view: ArchitectureView;
  layers: ReadonlyArray<{ id: ArchLayer; title: string; color: string }>;
  repos: string[];
  picked: string | null;
  onPick: (id: string) => void;
  work?: MapWork;
}) {
  const [hover, setHover] = useState<{ row: number; col: number } | null>(null);

  const { rows, cells, blocks } = useMemo(() => {
    const rank = new Map(layers.map((l, i) => [l.id, i]));
    const rows: ArchCluster[] = [...view.nodes].sort((a, b) =>
      (a.repo === null ? 1 : 0) - (b.repo === null ? 1 : 0)
      || (a.repo ?? '').localeCompare(b.repo ?? '')
      || (rank.get(a.layer) ?? 0) - (rank.get(b.layer) ?? 0)
      || a.label.localeCompare(b.label));
    const at = new Map(rows.map((c, i) => [c.id, i]));
    const cells = new Map<string, { row: number; col: number; weight: number; kind: ArchEdge['kind'] }>();
    for (const e of view.edges) {
      const row = at.get(e.source);
      const col = at.get(e.target);
      if (row === undefined || col === undefined || row === col) continue;
      const key = `${row}:${col}`;
      const cell = cells.get(key);
      // An HTTP call is the cross-app link worth seeing; it wins the colour.
      if (cell) {
        cell.weight += e.weight;
        if (e.kind === 'http') cell.kind = 'http';
      } else {
        cells.set(key, { row, col, weight: e.weight, kind: e.kind });
      }
    }
    const blocks: { repo: string | null; from: number; to: number }[] = [];
    rows.forEach((c, i) => {
      const last = blocks[blocks.length - 1];
      if (last && last.repo === c.repo) last.to = i;
      else blocks.push({ repo: c.repo, from: i, to: i });
    });
    return { rows, cells: [...cells.values()], blocks };
  }, [view, layers]);

  const max = Math.max(1, ...cells.map((c) => c.weight));
  const size = rows.length * CELL;
  const layerColor = (l: ArchLayer) => layers.find((x) => x.id === l)?.color ?? '#94a3b8';
  const color = (repo: string | null) => (repo ? repoColor(repo, repos) : '#8a8aa8');
  const hovered = hover && cells.find((c) => c.row === hover.row && c.col === hover.col);
  // Rows of lit boxes, and the cells where a lit box meets one in play.
  const workColor = work?.color ?? '#a78bfa';
  const litRows = rows.flatMap((c, i) => (work?.lit.has(c.id) ? [i] : []));
  const inPlay = (i: number) => !!work && (work.lit.has(rows[i].id) || work.implied.has(rows[i].id));
  const hotCell = (c: { row: number; col: number }) =>
    !!work && (work.lit.has(rows[c.row].id) || work.lit.has(rows[c.col].id)) && inPlay(c.row) && inPlay(c.col);

  return (
    <div className="h-full overflow-auto">
      <p className="sticky top-0 left-0 z-10 px-4 py-2 text-[13px] text-brand-mute bg-brand-ink/90 backdrop-blur border-b border-brand-border">
        {hover
          ? <>
              <span className="text-brand-text font-medium">{rows[hover.row].label}</span>
              {' uses '}
              <span className="text-brand-text font-medium">{rows[hover.col].label}</span>
              {hovered ? ` · ${hovered.weight} ${hovered.kind === 'http' ? 'HTTP' : hovered.kind} links` : ' · no link'}
            </>
          : 'A row uses each filled column. Squares on the diagonal are a repo talking to itself; anything else crosses repos. Click a name to open it.'}
      </p>
      <svg width={LABEL_W + size + 230} height={HEAD_H + size + 24} className="block">
        <g transform={`translate(${LABEL_W},${HEAD_H})`}>
          {blocks.map((b) => (
            <rect key={`blk-${b.from}`} x={b.from * CELL} y={b.from * CELL}
                  width={(b.to - b.from + 1) * CELL} height={(b.to - b.from + 1) * CELL}
                  fill={color(b.repo)} fillOpacity={0.08} stroke={color(b.repo)} strokeOpacity={0.5} />
          ))}
          {blocks.slice(1).map((b) => (
            <g key={`sep-${b.from}`} className="stroke-brand-border">
              <line x1={0} x2={size} y1={b.from * CELL} y2={b.from * CELL} />
              <line y1={0} y2={size} x1={b.from * CELL} x2={b.from * CELL} />
            </g>
          ))}
          {hover && (
            <g className="fill-brand-text" fillOpacity={0.05}>
              <rect x={0} y={hover.row * CELL} width={size} height={CELL} />
              <rect x={hover.col * CELL} y={0} width={CELL} height={size} />
            </g>
          )}
          {litRows.map((i) => (
            <g key={`lit-${i}`} fill={workColor} fillOpacity={0.1} className="animate-pulse">
              <rect x={0} y={i * CELL} width={size} height={CELL} />
              <rect x={i * CELL} y={0} width={CELL} height={size} />
            </g>
          ))}
          {cells.map((c) => {
            const hot = hotCell(c);
            return (
              <rect key={`${c.row}:${c.col}`} x={c.col * CELL + 2} y={c.row * CELL + 2}
                    width={CELL - 4} height={CELL - 4} rx={3} fill={hot ? workColor : KIND_COLOR[c.kind]}
                    fillOpacity={hot ? 1 : 0.35 + 0.65 * Math.log1p(c.weight) / Math.log1p(max)}
                    stroke={hot ? '#fff' : undefined} strokeWidth={hot ? 1 : 0}
                    style={hot ? { filter: `drop-shadow(0 0 5px ${workColor})` } : undefined} />
            );
          })}
          <rect width={size} height={size} fill="transparent"
                onMouseMove={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  const col = Math.floor((e.clientX - box.left) / CELL);
                  const row = Math.floor((e.clientY - box.top) / CELL);
                  setHover(row >= 0 && col >= 0 && row < rows.length && col < rows.length ? { row, col } : null);
                }}
                onMouseLeave={() => setHover(null)}
                onClick={() => hover && onPick(rows[hover.col].id)} />
        </g>

        {rows.map((c, i) => {
          const lit = !!work?.lit.has(c.id);
          const on = hover?.row === i || hover?.col === i || picked === c.id || lit;
          return (
            <g key={c.id}>
              <text x={LABEL_W - 10} y={HEAD_H + i * CELL + CELL / 2 + 4.5} textAnchor="end" fontSize={12.5}
                    className={lit ? 'cursor-pointer' : on ? 'fill-brand-text cursor-pointer' : 'fill-brand-mute cursor-pointer'}
                    fill={lit ? workColor : undefined}
                    fontWeight={on ? 600 : 400} onClick={() => onPick(c.id)}>
                {c.label.length > 30 ? `${c.label.slice(0, 29)}…` : c.label}
              </text>
              <rect x={LABEL_W - 6} y={HEAD_H + i * CELL + 3} width={3} height={CELL - 6} fill={layerColor(c.layer)} />
              <text transform={`translate(${LABEL_W + i * CELL + CELL / 2 + 4},${HEAD_H - 8}) rotate(-60)`}
                    fontSize={12} className={on ? 'fill-brand-text cursor-pointer' : 'fill-brand-mute cursor-pointer'}
                    onClick={() => onPick(c.id)}>
                {c.label.length > 20 ? `${c.label.slice(0, 19)}…` : c.label}
              </text>
            </g>
          );
        })}

        {blocks.map((b) => (
          <text key={`name-${b.from}`} x={LABEL_W + size + 10} y={HEAD_H + b.from * CELL + CELL / 2 + 4.5}
                fontSize={13} fontWeight={600} fill={color(b.repo)}>
            {b.repo ? shortRepo(b.repo) : 'shared'}
            <tspan fontWeight={400} className="fill-brand-mute">{`  ${b.to - b.from + 1} boxes`}</tspan>
          </text>
        ))}
      </svg>
    </div>
  );
}
