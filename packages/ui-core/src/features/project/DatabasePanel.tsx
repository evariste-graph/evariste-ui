/**
 * Environment → Database: sealed named databases only (what chat actually uses).
 *
 * The old "Describe" brief left phantom rows with no host ("Instance not set").
 * This panel reads ``listDatabases`` — real connections — grouped by host.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Database, Plus, Server } from 'lucide-react';

import {
  useApi,
  type DatabaseView,
} from '../../api/client';
import { Button } from '../../ui/Button';

type HostGroup = { host: string; items: DatabaseView[] };

function groupsOf(dbs: DatabaseView[], kind: 'production' | 'test'): HostGroup[] {
  const map = new Map<string, DatabaseView[]>();
  for (const d of dbs.filter((x) => x.kind === kind && x.host)) {
    const list = map.get(d.host) ?? [];
    list.push(d);
    map.set(d.host, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([host, items]) => ({
      host,
      items: items.sort((a, b) => (a.database || a.name).localeCompare(b.database || b.name)),
    }));
}

function slugName(catalog: string): string {
  const s = catalog.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return s.slice(0, 64) || 'db';
}

export function DatabasePanel({ projectId }: { projectId: string }) {
  const api = useApi();
  const [dbs, setDbs] = useState<DatabaseView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Production DB id used as credential source when adding a test catalog. */
  const [addingFrom, setAddingFrom] = useState<string | null>(null);
  const [catalogs, setCatalogs] = useState<string[]>([]);
  const [pick, setPick] = useState('');

  const load = useCallback(async () => {
    try {
      const view = await api.listDatabases(projectId);
      setDbs(view.databases);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, projectId]);

  useEffect(() => { void load(); }, [load]);

  // Import any Secrets connection strings not sealed yet (fills the viewer).
  const syncSecrets = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      const disc = await api.discoverDatabases(projectId);
      const pending = disc.items.filter((i) => !i.imported && i.host);
      if (pending.length) {
        await api.importDatabases(projectId, pending.map((i) => ({
          var: i.var,
          name: i.suggested_name,
          kind: i.kind === 'production' ? 'production' : 'test',
        })));
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [api, projectId, load]);

  const openAddTest = async (from: DatabaseView) => {
    setAddingFrom(from.id); setPick(''); setCatalogs([]); setError(null);
    try {
      const cat = await api.listDatabaseCatalogs(projectId, from.id);
      const taken = new Set(dbs.map((d) => (d.database || '').toLowerCase()).filter(Boolean));
      setCatalogs(cat.databases.filter((n: string) => !taken.has(n.toLowerCase())));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setAddingFrom(null);
    }
  };

  const confirmAddTest = async () => {
    if (!addingFrom || !pick) return;
    setBusy(true); setError(null);
    try {
      await api.importDatabaseCatalog(projectId, addingFrom, {
        catalog: pick,
        name: slugName(pick),
        kind: 'test',
      });
      setAddingFrom(null); setPick(''); setCatalogs([]);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const prod = useMemo(() => groupsOf(dbs, 'production'), [dbs]);
  const test = useMemo(() => groupsOf(dbs, 'test'), [dbs]);
  const prodSource = dbs.find((d) => d.id === addingFrom) ?? prod[0]?.items[0] ?? null;
  const broken = dbs.filter((d) => !d.host);

  return (
    <div className="max-w-5xl space-y-3">
      <div className="flex flex-wrap items-center gap-2 justify-end">
        <Button size="sm" variant="ghost" loading={busy} onClick={() => void syncSecrets()}>
          Import from Secrets
        </Button>
        {prodSource && (
          <Button size="sm" variant="primary" disabled={busy}
                  onClick={() => void openAddTest(prodSource)}>
            <Plus size={13} /> Set test database
          </Button>
        )}
      </div>

      {error && <p className="text-[12px] text-brand-danger">{error}</p>}

      {addingFrom && (
        <div className="surface p-3 space-y-2 max-w-md">
          <p className="text-[12.5px] text-brand-text">
            Add a catalog on <span className="font-mono">{prodSource?.host}</span> as test
          </p>
          {catalogs.length === 0 ? (
            <p className="text-[12px] text-brand-mute">No other catalogs on this host, or the server could not list them.</p>
          ) : (
            <select
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              className="input w-full h-9 text-[13px] font-mono"
            >
              <option value="">Choose database…</option>
              {catalogs.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          )}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => { setAddingFrom(null); setPick(''); }}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" loading={busy} disabled={!pick}
                    onClick={() => void confirmAddTest()}>
              Add as test
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <KindColumn title="Production" tone="#f87171" groups={prod} />
        <KindColumn title="Test" tone="#fbbf24" groups={test}
                    emptyHint={prod.length > 0 ? 'No test database yet — use Set test database.' : undefined} />
      </div>

      {broken.length > 0 && (
        <p className="text-[11.5px] text-brand-mute">
          {broken.length} sealed connection{broken.length > 1 ? 's' : ''} cannot be read
          (secret key changed). Re-import from Secrets: {broken.map((d) => d.name).join(', ')}.
        </p>
      )}
    </div>
  );
}

function KindColumn({ title, tone, groups, emptyHint }: {
  title: string;
  tone: string;
  groups: HostGroup[];
  emptyHint?: string;
}) {
  return (
    <section className="surface p-3 space-y-2 min-w-0">
      <p className="text-[12.5px] font-medium text-brand-text flex items-center gap-2">
        <span className="w-2 h-2 rounded-full" style={{ background: tone }} />
        {title}
      </p>
      {groups.length === 0 && (
        <p className="text-[12px] text-brand-mute">{emptyHint ?? 'No databases.'}</p>
      )}
      {groups.map((g) => (
        <div key={g.host} className="rounded-md border border-white/[0.06] bg-[#1c1d25] px-2.5 py-2 space-y-1.5 min-w-0">
          <p className="flex items-center gap-1.5 text-[12px] text-brand-text min-w-0">
            <Server size={11} className="text-brand-mute flex-shrink-0" />
            <span className="font-mono truncate" title={g.host}>{g.host}</span>
          </p>
          {g.items.map((d) => (
            <p key={d.id} className="pl-4 flex items-center gap-1.5 text-[12.5px] min-w-0">
              <Database size={11} className="text-brand-mute flex-shrink-0" />
              <span className="font-mono text-brand-text truncate" title={d.database || d.name}>
                {d.database || d.name}
              </span>
            </p>
          ))}
        </div>
      ))}
    </section>
  );
}
