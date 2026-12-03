/**
 * One row per agent turn: what was asked, which graph tools answered
 * it, what changed, and what that saved against opening the files.
 * Clicking a row opens how Évariste helped and how the number was reached.
 */
import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';

import { useApi, type SavingsLogRow } from '../../api/client';
import type { SavingsDetail } from '../../api/types';
import { formatSavedTime, formatTokens } from './formatSavings';

export function SavingsLedger({ projectId }: { projectId: string }) {
  const api = useApi();
  const [rows, setRows] = useState<SavingsLogRow[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  // Refetch on mount, when the tab is focused again, and on a slow poll —
  // recomputes on the server must show up without a full page reload.
  useEffect(() => {
    let alive = true;
    const load = () => {
      api.getProjectSavingsLog(projectId)
        .then((r) => { if (alive) setRows(r); })
        .catch(() => { if (alive) setRows([]); });
    };
    load();
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    const poll = window.setInterval(load, 20_000);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVis);
      window.clearInterval(poll);
    };
  }, [api, projectId]);

  if (rows === null) return null;
  const peak = Math.max(1, ...rows.map((r) => r.tokens_saved));
  return (
    <section className="mt-8">
      <div className="flex items-baseline justify-between mb-3">
        <h3 className="text-[13px] font-semibold text-brand-text">Change log</h3>
        <span className="text-[11px] text-brand-mute">
          {rows.length} {rows.length === 1 ? 'turn' : 'turns'} recorded
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="text-[12px] text-brand-mute">
          Each agent turn that uses the graph lands here with its savings.
        </p>
      ) : (
        <ol className="surface divide-y divide-brand-border">
          {rows.map((r) => {
            const open = openId === r.id;
            const unmeasured = baselineMissing(r);
            // A turn that never asked the graph saved nothing; "0 tokens" in green said otherwise.
            const unused = r.tool_calls === 0;
            return (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : r.id)}
                  aria-expanded={open}
                  className="w-full text-left px-4 py-3 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 hover:bg-white/[0.02]"
                >
                  <p className="text-[13px] text-brand-text truncate flex items-center gap-1.5">
                    <ChevronRight
                      size={13}
                      className={`flex-shrink-0 text-brand-mute transition-transform ${open ? 'rotate-90' : ''}`}
                    />
                    <span className="truncate">{r.question ?? 'Agent turn'}</span>
                  </p>
                  <p className={`text-[13px] font-semibold text-right tabular-nums ${
                    unused ? 'text-brand-mute font-normal' : unmeasured ? 'text-brand-warning' : 'text-brand-success'
                  }`}>
                    {unused ? 'No graph calls'
                      : unmeasured ? 'Not measured'
                        : `${hasDetail(r.detail) && r.detail.estimated ? '≈ ' : ''}${formatTokens(r.tokens_saved)} tokens${
                          hasDetail(r.detail) && r.detail.usd_saved ? ` · ${usd(r.detail.usd_saved)}` : ''}`}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-brand-mute pl-5">
                    <span>{new Date(r.created_at * 1000).toLocaleString()}</span>
                    {r.files_changed > 0 && <span>· {r.files_changed} {r.files_changed === 1 ? 'file' : 'files'} changed</span>}
                    {r.nodes_touched > 0 && <span>· {r.nodes_touched} symbols</span>}
                    {Object.entries(r.tools).map(([tool, n]) => (
                      <span key={tool} className="px-1.5 rounded-full border border-brand-border font-mono text-[10px]">
                        {tool}{n > 1 ? ` ×${n}` : ''}
                      </span>
                    ))}
                  </div>
                  <p className="text-[11px] text-brand-mute text-right tabular-nums">
                    {unused ? ''
                      : unmeasured ? 'Source baseline unavailable'
                        : `${formatSavedTime(Math.round(r.seconds_saved))} saved`}
                  </p>
                  <div className="col-span-2 h-1 rounded-full bg-brand-border/60 overflow-hidden">
                    {!unmeasured && !unused && (
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-brand-navy to-brand-accent"
                        style={{ width: `${Math.max(2, (r.tokens_saved / peak) * 100)}%` }}
                      />
                    )}
                  </div>
                </button>
                {open && <HowItHelped row={r} />}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** ``detail`` is ``{}`` on old rows; ``'steps' in d`` tells the two apart. */
function hasDetail(d: SavingsLogRow['detail']): d is SavingsDetail {
  return 'steps' in d;
}

/** A graph answer was measured, but its snapshot carried no source text.
 * Zero here means "no baseline", not "the graph saved nothing". */
function baselineMissing(row: SavingsLogRow): boolean {
  return hasDetail(row.detail)
    && row.detail.graph_tokens > 0
    && row.detail.file_chars === 0;
}

const kb = (chars: number) => `${(chars / 1000).toFixed(chars < 10_000 ? 1 : 0)}k chars`;
const usd = (n: number) => `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;

function HowItHelped({ row }: { row: SavingsLogRow }) {
  const d = row.detail;
  if (!hasDetail(d)) {
    return (
      <div className="px-4 pb-4 pl-9 text-[12px] text-brand-mute">
        This turn was logged before Évariste kept the breakdown. Turns from now on show
        each graph call and the files it replaced.
      </div>
    );
  }
  const fileCount = new Set(
    d.steps.flatMap((s) => s.files.filter((f) => !f.read_anyway).map((f) => f.path)),
  ).size;
  const unmeasured = baselineMissing(row);
  return (
    <div className="px-4 pb-4 pl-9 space-y-3 text-[12px]">
      <p className="text-brand-text leading-relaxed">
        Évariste answered with {d.steps.length} graph {d.steps.length === 1 ? 'call' : 'calls'}.
        {unmeasured
          ? ' This snapshot did not include source text, so the whole-file baseline could not be measured.'
          : ` That spared opening ${fileCount} ${fileCount === 1 ? 'file' : 'files'} whole.`}
      </p>
      <ul className="space-y-1.5">
        {d.steps.map((s, i) => (
          <li key={i} className="font-mono text-[11px] leading-relaxed">
            <span className="text-brand-violet">{s.tool}</span>
            {s.target && <span className="text-brand-text"> {s.target}</span>}
            <span className="text-brand-mute"> · sent {kb(s.result_chars)}</span>
            {s.files.length > 0 && (
              <span className="text-brand-mute">
                {' instead of '}
                {s.files
                  .map((f) => `${f.path} (${kb(f.chars)}${f.read_anyway ? ', read whole anyway: not counted' : ''})`)
                  .join(', ')}
              </span>
            )}
            {!s.measured && <span className="text-brand-mute"> · not counted, no token count from the provider</span>}
          </li>
        ))}
      </ul>
      <div className="rounded-lg border border-brand-border bg-white/[0.02] px-3 py-2 space-y-1 text-[11px] text-brand-mute tabular-nums">
        <p>
          Graph answers cost <span className="text-brand-text">{formatTokens(d.graph_tokens)} tokens</span>
          {' '}({kb(d.graph_chars)}), {d.estimated
            ? 'estimated at 4 characters a token: Cursor reports one total for the whole run.'
            : 'counted by the model provider.'}
        </p>
        {unmeasured ? (
          <p className="text-brand-warning">
            Savings not measured: rescan with a current Évariste agent so the snapshot includes source text.
          </p>
        ) : (
          <>
            <p>
              The same files read whole: {kb(d.file_chars)} at that rate ≈{' '}
              <span className="text-brand-text">{formatTokens(d.file_tokens)} tokens</span>.
            </p>
            <p>
              Kept out of one request: {formatTokens(d.file_tokens)} − {formatTokens(d.graph_tokens)} ={' '}
              <span className="text-brand-text">{formatTokens(d.once_tokens ?? row.tokens_saved)} tokens</span>
              {' '}· at {d.seconds_per_1k_tokens} s per 1k tokens ≈ {formatSavedTime(Math.round(row.seconds_saved))}.
            </p>
            {(d.resent_tokens ?? 0) > 0 && (
              <p>
                Every later request re-sends what came before, so the same files stayed out of
                up to {d.resend_cap} more: +{formatTokens(d.resent_tokens ?? 0)} tokens.
              </p>
            )}
            <p>
              Saved: <span className="text-brand-success">{formatTokens(row.tokens_saved)} tokens</span>
              {d.usd_saved ? <>, about <span className="text-brand-success">{usd(d.usd_saved)}</span> at {row.model ?? 'the model'}'s
                input price (re-sends at the cached rate)</> : null}.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
