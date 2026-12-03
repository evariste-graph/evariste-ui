/**
 * Graph savings over time, from ``GET /user/savings/history``.
 *
 * Each day is one bar as tall as the turns would have cost opening
 * files. The solid part is what the graph reads actually cost; the
 * hatched part on top is what they spared. Under the chart, what the
 * graph store keeps: memories, snapshots, nodes, flags.
 *
 * Without ``projectId`` it sums every project of the account.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Brain, Flag, History, Network, type LucideIcon } from 'lucide-react';

import { useApi, type SavingsDay, type SavingsHistory } from '../../api/client';
import { Segmented } from '../../ui/Segmented';
import { dayLabel, formatSavedTime, formatTokens, niceCeil } from './formatSavings';

type Metric = 'tokens' | 'time';
const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];

const HATCH =
  'repeating-linear-gradient(135deg, rgba(52,211,153,0.55) 0 2px, rgba(52,211,153,0.16) 2px 5px)';

function parts(d: SavingsDay, metric: Metric) {
  return metric === 'tokens'
    ? { spent: d.tokens_spent, saved: d.tokens_saved }
    : { spent: d.seconds_spent, saved: d.seconds_saved };
}

export function SavingsChart({ projectId }: { projectId?: string }) {
  const api = useApi();
  const [range, setRange] = useState<Range>(30);
  const [metric, setMetric] = useState<Metric>('tokens');
  const [data, setData] = useState<SavingsHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => {
      api.getSavingsHistory(range, projectId).then(
        (h) => { if (live) { setData(h); setError(null); } },
        (e) => { if (live) setError(e instanceof Error ? e.message : String(e)); },
      );
    };
    load();
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    const poll = window.setInterval(load, 20_000);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVis);
      window.clearInterval(poll);
    };
  }, [api, range, projectId]);

  if (!data) {
    return (
      <section className="surface p-5 h-[332px] animate-pulse">
        {error && <p className="text-[12px] text-brand-danger">{error}</p>}
      </section>
    );
  }

  const fmt = metric === 'tokens' ? formatTokens : formatSavedTime;
  const saved = metric === 'tokens' ? data.tokens_saved : data.seconds_saved;
  const spent = metric === 'tokens' ? data.tokens_spent : data.seconds_spent;
  const without = saved + spent;
  const share = without > 0 ? Math.round((saved / without) * 100) : 0;
  const ceiling = niceCeil(Math.max(...data.days.map((d) => {
    const p = parts(d, metric);
    return p.spent + p.saved;
  })));
  const shown = hover === null ? null : data.days[hover];
  const knowledge = data.knowledge;
  const mid = Math.floor(data.days.length / 2);

  return (
    <section className="surface p-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-brand-mute">
            Saved by the graph
          </div>
          <div className="mt-1 flex items-baseline gap-3 flex-wrap">
            <span className="text-[30px] leading-none font-semibold tabular-nums bg-brand-gradient bg-clip-text text-transparent">
              {fmt(saved)}
            </span>
            <span className="text-[12px] text-brand-mute">
              {without > 0 ? (
                <>
                  of {fmt(without)} without Évariste ·{' '}
                  <span className="text-brand-success tabular-nums">−{share}%</span>
                </>
              ) : (
                'Ask in the chat: each graph read lands here.'
              )}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Segmented
            value={metric}
            options={[['tokens', 'Tokens'], ['time', 'Time']]}
            onChange={setMetric}
          />
          <Segmented
            value={range}
            options={RANGES.map((r) => [r, `${r}d`] as const)}
            onChange={setRange}
          />
        </div>
      </header>

      <div className="mt-5 space-y-1.5">
        <CompareRow label="Without Évariste" value={fmt(without)} width={without > 0 ? 100 : 0} hatched />
        <CompareRow
          label="With Évariste"
          value={fmt(spent)}
          width={without > 0 ? (spent / without) * 100 : 0}
        />
      </div>

      <div className="relative mt-6 h-40" onMouseLeave={() => setHover(null)}>
        {[1, 0.5].map((f) => (
          <div
            key={f}
            className="absolute inset-x-0 border-t border-dashed border-brand-border"
            style={{ bottom: `${f * 100}%` }}
          >
            <span className="absolute right-0 -top-4 text-[10px] text-brand-mute tabular-nums">
              {fmt(Math.round(ceiling * f))}
            </span>
          </div>
        ))}
        <div className="absolute inset-0 border-b border-brand-border-strong flex items-end gap-[2px]">
          {data.days.map((d, i) => {
            const p = parts(d, metric);
            return (
              <div
                key={d.day}
                onMouseEnter={() => setHover(i)}
                className={[
                  'flex-1 h-full flex flex-col justify-end rounded-t-[3px] transition-colors',
                  hover === i ? 'bg-white/[0.04]' : '',
                ].join(' ')}
              >
                <Bar value={p.saved} ceiling={ceiling} style={{ backgroundImage: HATCH }} round />
                <Bar
                  value={p.spent}
                  ceiling={ceiling}
                  className="bg-brand-accent"
                  round={p.saved === 0}
                />
              </div>
            );
          })}
        </div>
        {shown && hover !== null && (
          <Tooltip left={((hover + 0.5) / data.days.length) * 100}>
            <div className="text-brand-text font-medium">{dayLabel(shown.day)}</div>
            <TipRow swatch={{ backgroundImage: HATCH }} label="Saved" value={fmt(parts(shown, metric).saved)} />
            <TipRow swatch={{ background: '#8b7cff' }} label="Spent" value={fmt(parts(shown, metric).spent)} />
            <div className="mt-1 pt-1 border-t border-brand-border text-brand-mute">
              {shown.turns} {shown.turns === 1 ? 'turn' : 'turns'}
            </div>
          </Tooltip>
        )}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-brand-mute tabular-nums">
        <span>{dayLabel(data.days[0].day)}</span>
        <span>{dayLabel(data.days[mid].day)}</span>
        <span>{dayLabel(data.days[data.days.length - 1].day)}</span>
      </div>

      <div className="mt-3 flex items-center gap-4 text-[11px] text-brand-mute">
        <Legend swatch={{ background: '#8b7cff' }} label="Graph reads (what you paid)" />
        <Legend swatch={{ backgroundImage: HATCH }} label="Spared (files it did not open)" />
      </div>

      <div className="mt-5 pt-4 border-t border-brand-border grid grid-cols-2 sm:grid-cols-4 sm:divide-x divide-brand-border">
        <Knowledge icon={Brain} label="Knowledge graphs" value={data.knowledge.memories}
          insight={knowledge.memories === 0 ? 'None yet. Agents add verified knowledge as they work' : 'Agents read this knowledge before opening files'} />
        <Knowledge icon={History} label="Snapshots" value={data.knowledge.snapshots}
          insight={knowledge.snapshots > 1 ? 'Any version can be compared or restored' : 'One version so far'} />
        <Knowledge icon={Network} label="Nodes" value={data.knowledge.nodes}
          insight={`Linked by ${formatTokens(knowledge.edges)} edges`} />
        <Knowledge icon={Flag} label="Flags" value={data.knowledge.flags}
          insight={knowledge.flags === 0 ? 'No gaps reported in the map' : 'Gaps agents hit in the map'}
          warn={knowledge.flags > 0} />
      </div>
    </section>
  );
}

function Bar({ value, ceiling, className = '', style, round = false }: {
  value: number;
  ceiling: number;
  className?: string;
  style?: React.CSSProperties;
  round?: boolean;
}) {
  if (value <= 0) return null;
  return (
    <div
      className={[className, round ? 'rounded-t-[3px]' : ''].join(' ')}
      style={{ ...style, height: `max(2px, ${(value / ceiling) * 100}%)` }}
    />
  );
}

function CompareRow({ label, value, width, hatched = false }: {
  label: string;
  value: string;
  width: number;
  hatched?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 text-[11px]">
      <span className="w-28 shrink-0 text-brand-mute">{label}</span>
      <div className="flex-1 h-2 rounded-full bg-white/[0.04] overflow-hidden">
        <div
          className={['h-full rounded-full transition-[width] duration-500', hatched ? '' : 'bg-brand-gradient'].join(' ')}
          style={{
            width: `${width}%`,
            backgroundImage: hatched
              ? 'repeating-linear-gradient(135deg, rgba(138,143,152,0.5) 0 2px, rgba(138,143,152,0.15) 2px 5px)'
              : undefined,
          }}
        />
      </div>
      <span className="w-12 text-right tabular-nums text-brand-text">{value}</span>
    </div>
  );
}

function Tooltip({ left, children }: { left: number; children: ReactNode }) {
  return (
    <div
      className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full min-w-[128px] rounded-lg border border-brand-border bg-brand-panel-raised px-2.5 py-2 text-[11px] shadow-elev-2"
      style={{ left: `clamp(64px, ${left}%, calc(100% - 64px))` }}
    >
      {children}
    </div>
  );
}

function TipRow({ swatch, label, value }: { swatch: React.CSSProperties; label: string; value: string }) {
  return (
    <div className="mt-1 flex items-center gap-1.5">
      <span className="w-2 h-2 rounded-sm" style={swatch} />
      <span className="text-brand-mute">{label}</span>
      <span className="ml-auto pl-3 tabular-nums text-brand-text">{value}</span>
    </div>
  );
}

function Legend({ swatch, label }: { swatch: React.CSSProperties; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-sm" style={swatch} />
      {label}
    </span>
  );
}

/** One figure of what the graph keeps: the label with its icon drawn
 *  bare beside it, the number, and one line on what it means. */
function Knowledge({ icon: Icon, label, value, insight, warn = false }: {
  icon: LucideIcon;
  label: string;
  value: number;
  insight: string;
  warn?: boolean;
}) {
  return (
    <div className="min-w-0 py-1 sm:px-5 sm:first:pl-0 sm:last:pr-0">
      <div className="flex items-center gap-1.5 text-[12px] text-brand-mute">
        <Icon size={13} strokeWidth={1.75} className={warn ? 'text-amber-300' : undefined} />
        {label}
      </div>
      <div className="mt-1.5 text-[24px] leading-none font-semibold tabular-nums tracking-tight text-brand-text">
        {formatTokens(value)}
      </div>
      <div className="mt-1.5 text-[12px] leading-snug text-brand-mute">{insight}</div>
    </div>
  );
}
