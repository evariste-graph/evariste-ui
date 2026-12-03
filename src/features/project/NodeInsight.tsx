/**
 * What Évariste knows about one symbol: its memory (annotations with
 * notes), who calls it, what it calls, HTTP links, tables it reads or
 * writes, and what breaks upstream if it changes.
 *
 * Used by the architecture map and by the symbol explorer.
 */
import { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Database, FlaskConical, Globe, Radar } from 'lucide-react';

import { useApi, type NodeDetail } from '../../api/client';
import type { NodeLink } from '../../api/types';

const _LABEL_TONE: Record<string, string> = {
  verified: 'text-brand-success border-brand-success/40',
  http_gate: 'text-brand-accent border-brand-accent/40',
  http_client: 'text-brand-accent border-brand-accent/40',
  external_io: 'text-brand-warning border-brand-warning/40',
  hot_path: 'text-brand-danger border-brand-danger/40',
};

export function NodeInsight({
  projectId,
  nodeId,
  onPick,
}: {
  projectId: string;
  nodeId: string;
  onPick?: (id: string) => void;
}) {
  const api = useApi();
  const [detail, setDetail] = useState<NodeDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // ``alive`` drops a late response after the user clicked elsewhere.
    let alive = true;
    setDetail(null);
    setError(null);
    api.getProjectNode(projectId, nodeId)
      .then((d) => { if (alive) setDetail(d); })
      .catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [api, projectId, nodeId]);

  if (error) return <p className="p-4 text-[12px] text-brand-danger">{error}</p>;
  if (!detail) return <p className="p-4 text-[12px] text-brand-mute">Reading the graph…</p>;

  const notes = detail.annotations.filter((a) => a.notes);
  const tags = detail.annotations.filter((a) => !a.notes);
  const models = Object.entries(detail.models);
  return (
    <div className="p-4 space-y-5 text-[12px]">
      <header className="space-y-1">
        <p className="text-[10px] uppercase tracking-[0.14em] text-brand-mute">
          {detail.layer ?? detail.kind}{detail.repo ? ` · ${detail.repo}` : ''}
        </p>
        <h4 className="text-[15px] font-semibold text-brand-text break-all">
          {detail.route ?? detail.label}
        </h4>
        {detail.file && (
          <p className="font-mono text-[11px] text-brand-mute break-all">
            {detail.file.split('/').slice(-3).join('/')}{detail.line ? `:${detail.line}` : ''}
          </p>
        )}
      </header>

      <Section title="Knowledge graphs">
        {notes.length === 0 && tags.length === 0 && (
          <p className="text-brand-mute">No annotation yet. An agent stamps one after it verifies a change here.</p>
        )}
        {notes.map((a, i) => (
          <blockquote key={i} className="border-l-2 border-brand-accent/60 pl-3 text-brand-text leading-relaxed">
            {a.notes}
            <span className="block mt-1 text-[10px] uppercase tracking-wider text-brand-mute">
              {a.label}{a.source ? ` · ${a.source}` : ''}
            </span>
          </blockquote>
        ))}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((a) => (
              <span
                key={a.label}
                className={`px-2 py-0.5 rounded-full border text-[10px] ${_LABEL_TONE[a.label] ?? 'text-brand-mute border-brand-border'}`}
              >
                {a.label}
              </span>
            ))}
          </div>
        )}
      </Section>

      <Section title="Blast radius" icon={<Radar size={12} />}>
        <p className="text-brand-text">
          {detail.impact.symbols} upstream {detail.impact.symbols === 1 ? 'symbol' : 'symbols'}
          {detail.impact.routes.length > 0 && ` · ${detail.impact.routes.length} routes`}
        </p>
        {detail.impact.routes.map((r) => (
          <p key={r} className="font-mono text-[11px] text-brand-mute">{r}</p>
        ))}
      </Section>

      {models.length > 0 && (
        <Section title="Data" icon={<Database size={12} />}>
          {models.map(([m, op]) => (
            <p key={m} className="flex justify-between">
              <span className="text-brand-text">{m}</span>
              <span className={op === 'write' ? 'text-brand-warning' : 'text-brand-mute'}>{op}</span>
            </p>
          ))}
        </Section>
      )}

      {(detail.http_in.length > 0 || detail.http_out.length > 0) && (
        <Section title="HTTP" icon={<Globe size={12} />}>
          <Links rows={detail.http_in} prefix="fetched by" onPick={onPick} />
          <Links rows={detail.http_out} prefix="fetches" onPick={onPick} />
        </Section>
      )}

      {detail.tests && (
        <Section title={`Tests · ${detail.tests.length}`} icon={<FlaskConical size={12} />}>
          {detail.tests.length === 0 ? (
            <p className="text-brand-warning">No test reaches this symbol.</p>
          ) : (
            detail.tests.map((t) => (
              <p key={t} className="font-mono text-[11px] text-brand-text truncate" title={t}>
                {t.split('.').slice(-2).join('.')}
              </p>
            ))
          )}
        </Section>
      )}

      <Section title={`Called by · ${detail.callers.length}`} icon={<ArrowDownLeft size={12} />}>
        <Links rows={detail.callers} onPick={onPick} />
      </Section>
      <Section title={`Calls · ${detail.callees.length}`} icon={<ArrowUpRight size={12} />}>
        <Links rows={detail.callees} onPick={onPick} />
      </Section>

      {detail.docstring && (
        <Section title="Docstring">
          <p className="text-brand-mute leading-relaxed whitespace-pre-line">{detail.docstring.slice(0, 600)}</p>
        </Section>
      )}
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h5 className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-brand-mute">
        {icon}{title}
      </h5>
      {children}
    </section>
  );
}

function Links({ rows, prefix, onPick }: { rows: NodeLink[]; prefix?: string; onPick?: (id: string) => void }) {
  if (rows.length === 0) return <p className="text-brand-mute">None.</p>;
  return (
    <ul className="space-y-1">
      {rows.map((r) => (
        <li key={`${r.id}-${r.edge}`}>
          <button
            type="button"
            onClick={() => onPick?.(r.id)}
            className="w-full text-left truncate text-brand-text hover:text-brand-accent"
            title={r.id}
          >
            {prefix && <span className="text-brand-mute">{prefix} </span>}
            {r.route ?? r.label}
          </button>
        </li>
      ))}
    </ul>
  );
}
