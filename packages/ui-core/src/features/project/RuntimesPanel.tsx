/**
 * Environment → Runtimes: one version picker per language (dotnet / node /
 * python / flutter). Same row shape for all — detected from the checkout,
 * overridable; install happens on next Live / migrate / shell use.
 */
import { useCallback, useEffect, useState } from 'react';
import { Boxes } from 'lucide-react';

import { useApi, type RuntimeEntry, type RuntimesView } from '../../api/client';
import { Button } from '../../ui/Button';

export function RuntimesPanel({ projectId }: { projectId: string }) {
  const api = useApi();
  const [view, setView] = useState<RuntimesView | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api.getRuntimes(projectId);
      setView(next);
      setDraft(Object.fromEntries(next.runtimes.map((r) => [r.language, r.version])));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, projectId]);
  useEffect(() => { void load(); }, [load]);

  const dirty = view != null && view.runtimes.some((r) => draft[r.language] !== r.version);

  const save = async () => {
    if (!view) return;
    setSaving(true); setError(null);
    try {
      const versions: Record<string, string> = {};
      for (const r of view.runtimes) {
        const next = draft[r.language] ?? r.version;
        if (next !== r.version) versions[r.language] = next;
      }
      const saved = await api.putRuntimes(projectId, versions);
      setView(saved);
      setDraft(Object.fromEntries(saved.runtimes.map((r) => [r.language, r.version])));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  if (!view) {
    return <p className="text-[12.5px] text-brand-mute">{error ?? 'Reading runtimes…'}</p>;
  }

  return (
    <div className="max-w-3xl space-y-3">
      <p className="text-[12px] text-brand-mute">
        SDK used by Live, chat shell, and migrations. Shared on the machine under
        versioned folders — pick per project, not per user.
      </p>
      {error && <p className="text-[12px] text-brand-danger">{error}</p>}
      <div className="rounded-md border border-white/[0.06] bg-[#1c1d25] divide-y divide-white/[0.06]">
        {view.runtimes.map((r) => (
          <RuntimeRow
            key={r.language}
            entry={r}
            value={draft[r.language] ?? r.version}
            onChange={(v) => setDraft((d) => ({ ...d, [r.language]: v }))}
          />
        ))}
      </div>
      <div className="flex justify-end">
        <Button size="sm" variant="primary" loading={saving} disabled={!dirty}
                onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  );
}

function RuntimeRow({ entry, value, onChange }: {
  entry: RuntimeEntry;
  value: string;
  onChange: (v: string) => void;
}) {
  const source =
    entry.source === 'manual' ? 'manual'
      : entry.detected ? `detected ${entry.detected}`
        : 'default';
  return (
    <div className="flex flex-wrap items-center gap-3 px-3 py-2.5 min-w-0">
      <div className="flex items-center gap-2 w-28 flex-shrink-0">
        <Boxes size={12} className="text-brand-mute" />
        <span className="text-[13px] text-brand-text">{entry.label}</span>
      </div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 min-w-[5.5rem] rounded-md border border-brand-border bg-[#17181f] px-2 text-[12.5px] font-mono text-brand-text focus:outline-none focus:border-brand-accent"
      >
        {entry.options.map((opt) => (
          <option key={opt} value={opt}>{opt}</option>
        ))}
      </select>
      <span className="text-[11px] text-brand-mute truncate">{source}</span>
      <span className={`text-[11px] ml-auto ${entry.installed ? 'text-emerald-400/90' : 'text-brand-mute'}`}>
        {entry.installed ? 'on disk' : 'install on use'}
      </span>
    </div>
  );
}
