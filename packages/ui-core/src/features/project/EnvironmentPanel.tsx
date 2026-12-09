/**
 * Project Environment — Replit-style Secrets & Parameters grouped by service,
 * with an explicit Service + File column on every row.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Boxes, Check, Copy, Database, ExternalLink, Eye, EyeOff, FileCode2, KeyRound, Link2,
  MoreVertical, Pencil, Plus, Rocket, Search, Server, Trash2, X,
} from 'lucide-react';

import { useApi, type EnvironmentView } from '../../api/client';
import { Button } from '../../ui/Button';
import { Pill } from '../../ui/Pill';
import { DatabasePanel } from './DatabasePanel';
import { RuntimesPanel } from './RuntimesPanel';
import { parseEnv } from './TestDbPanel';

type VarRow = {
  name: string;
  service: string;
  role: string;
  file: string;
  masked: string | null;
  isSet: boolean;
  sharedWith: string[];
  /** Sibling Live slug this URL should hit; Live rewrites at spawn. */
  liveService: string | null;
  liveUrl: string | null;
};

type ServiceGroup = {
  repo: string;
  service: string;
  role: 'frontend' | 'backend' | 'mobile' | 'unknown';
  kind: string | null;
  launchCmd: string | null;
  flyApp: string | null;
  flyRegion: string | null;
  rows: VarRow[];
};

const ROLE_VARIANT: Record<string, 'accent' | 'success' | 'warning' | 'neutral'> = {
  frontend: 'accent',
  backend: 'success',
  mobile: 'warning',
  unknown: 'neutral',
};

function shortRepo(name: string): string {
  const slash = name.lastIndexOf('/');
  return slash >= 0 ? name.slice(slash + 1) : name;
}

export function EnvironmentPanel({ projectId }: { projectId: string }) {
  const api = useApi();
  const [view, setView] = useState<EnvironmentView | null>(null);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [visibleKeys, setVisibleKeys] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState('');
  const [serviceFilter, setServiceFilter] = useState<string>('all');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deployingRepo, setDeployingRepo] = useState<string | null>(null);
  const [addingNew, setAddingNew] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');
  const [editingCell, setEditingCell] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingVal, setEditingVal] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [tab, setTab] = useState<'secrets' | 'database' | 'runtimes'>('secrets');
  const [bulk, setBulk] = useState('');
  // Pasted keys the user unticked (kept as they are).
  const [skip, setSkip] = useState<Set<string>>(() => new Set());
  // Alert lines when Évariste auto-pointed URL vars at Live services.
  const [liveAlerts, setLiveAlerts] = useState<string[]>([]);

  const loadRevealed = useCallback(async () => {
    try {
      const res = await api.revealEnvironmentVars(projectId);
      setRevealed(res.values ?? {});
      return res.values ?? {};
    } catch {
      return {};
    }
  }, [api, projectId]);

  const load = useCallback(async () => {
    try {
      const [next] = await Promise.all([
        api.getEnvironment(projectId),
        loadRevealed(),
      ]);
      setView(next);
      if (next.live_url_changes && next.live_url_changes.length > 0) {
        setLiveAlerts(next.live_url_changes);
        // Auto-reveal the URL vars we just rewrote so the user sees the new address.
        const changedKeys = next.live_url_changes
          .map((c) => c.split('→')[0]?.trim())
          .filter(Boolean) as string[];
        setVisibleKeys((prev) => new Set([...prev, ...changedKeys]));
        void loadRevealed();
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, projectId, loadRevealed]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!openMenu) return;
    const onDoc = () => setOpenMenu(null);
    document.addEventListener('click', onDoc);
    return () => document.removeEventListener('click', onDoc);
  }, [openMenu]);

  // Build per-service groups and track which variables are shared across services.
  const groups = useMemo<ServiceGroup[]>(() => {
    if (!view) return [];
    const ownersByKey = new Map<string, Set<string>>();
    for (const app of view.apps) {
      const svc = shortRepo(app.repo);
      for (const v of app.vars ?? []) {
        const set = ownersByKey.get(v.name) ?? new Set<string>();
        set.add(svc);
        ownersByKey.set(v.name, set);
      }
    }

    const out: ServiceGroup[] = view.apps.map((app) => {
      const svc = shortRepo(app.repo);
      const rows: VarRow[] = (app.vars ?? []).map((v) => {
        const owners = [...(ownersByKey.get(v.name) ?? [])].filter((o) => o !== svc);
        const hasVal = Boolean(revealed[v.name] || v.value);
        return {
          name: v.name,
          service: svc,
          role: app.role,
          file: v.source,
          masked: v.value,
          isSet: v.is_set || hasVal,
          sharedWith: owners,
          liveService: v.live_service ?? null,
          liveUrl: v.live_url ?? null,
        };
      });
      rows.sort((a, b) => {
        if (a.isSet !== b.isSet) return a.isSet ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      return {
        repo: app.repo,
        service: svc,
        role: app.role,
        kind: app.kind,
        launchCmd: app.launch_cmd ?? null,
        flyApp: app.fly_app ?? null,
        flyRegion: app.fly_region ?? null,
        rows,
      };
    });

    // Any custom secrets not attached to a repo get their own "Project overrides" group.
    const seenKeys = new Set<string>();
    for (const g of out) for (const r of g.rows) seenKeys.add(r.name);
    const customRows: VarRow[] = [];
    for (const [k, maskedVal] of Object.entries(view.applied ?? {})) {
      if (k === 'EVARISTE_TEST_DB' || seenKeys.has(k)) continue;
      customRows.push({
        name: k,
        service: 'all services',
        role: 'unknown',
        file: 'Custom secret',
        masked: maskedVal,
        isSet: true,
        sharedWith: [],
        liveService: null,
        liveUrl: null,
      });
    }
    if (customRows.length > 0) {
      out.push({
        repo: 'custom',
        service: 'all services',
        role: 'unknown',
        kind: null,
        launchCmd: null,
        flyApp: null,
        flyRegion: null,
        rows: customRows,
      });
    }
    return out;
  }, [view, revealed]);

  const totalVars = useMemo(
    () => groups.reduce((n, g) => n + g.rows.length, 0),
    [groups],
  );

  const filteredGroups = useMemo<ServiceGroup[]>(() => {
    const q = filter.trim().toLowerCase();
    return groups
      .filter((g) => serviceFilter === 'all' || g.service === serviceFilter)
      .map((g) => ({
        ...g,
        rows: !q
          ? g.rows
          : g.rows.filter(
              (r) =>
                r.name.toLowerCase().includes(q) ||
                r.service.toLowerCase().includes(q) ||
                r.file.toLowerCase().includes(q),
            ),
      }))
      .filter((g) => g.rows.length > 0 || serviceFilter === g.service);
  }, [groups, filter, serviceFilter]);

  // Each pasted key, and what it would replace: a value already set,
  // with the services that read it.
  const pasted = useMemo(() => {
    const parsed = parseEnv(bulk);
    const owners = new Map<string, { services: string[]; masked: string | null }>();
    for (const g of groups) for (const r of g.rows) {
      if (!r.isSet) continue;
      const cur = owners.get(r.name) ?? { services: [], masked: r.masked };
      if (g.service !== 'all services') cur.services.push(g.service);
      owners.set(r.name, cur);
    }
    return Object.entries(parsed).map(([name, value]) => ({ name, value, existing: owners.get(name) ?? null }));
  }, [bulk, groups]);

  function flashCopy(id: string) {
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  }

  async function copyText(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      flashCopy(id);
    } catch {
      setError('Could not copy to clipboard.');
    }
  }

  async function copyValue(cellId: string, name: string) {
    let val = revealed[name];
    if (val === undefined) {
      const fresh = await loadRevealed();
      val = fresh[name];
    }
    await copyText(`val:${cellId}`, val ?? '');
  }

  async function toggleReveal(name: string) {
    if (!visibleKeys.has(name) && revealed[name] === undefined) {
      await loadRevealed();
    }
    setVisibleKeys((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  async function startEdit(cellId: string, name: string) {
    let val = revealed[name];
    if (val === undefined) {
      const fresh = await loadRevealed();
      val = fresh[name];
    }
    setEditingCell(cellId);
    setEditingName(name);
    setEditingVal(val ?? '');
    setOpenMenu(null);
  }

  /** Save value; when ``from`` differs, rename (unset the old key, set the new). */
  async function saveVar(name: string, value: string, from?: string) {
    const cleanKey = name.trim();
    if (!cleanKey) return;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(cleanKey)) {
      setError('Names must be letters, digits and underscores (e.g. VITE_CLERK_PUBLISHABLE_KEY).');
      return;
    }
    const oldKey = (from ?? cleanKey).trim();
    const renamed = oldKey !== cleanKey;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const next = await api.putEnvironmentVars(projectId, {
        set: { [cleanKey]: value },
        unset: renamed ? [oldKey] : [],
      });
      setView(next);
      setRevealed((prev) => {
        const copy = { ...prev, [cleanKey]: value };
        if (renamed) delete copy[oldKey];
        return copy;
      });
      setEditingCell(null);
      setEditingName('');
      setAddingNew(false);
      setNewKey('');
      setNewVal('');
      const label = renamed ? `Renamed ${oldKey} → ${cleanKey}` : `Saved ${cleanKey}`;
      setNote(next.preview_restarted ? `${label} and restarted Live.` : `${label}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function deleteVar(name: string) {
    setBusy(true);
    setError(null);
    setNote(null);
    setOpenMenu(null);
    try {
      const next = await api.putEnvironmentVars(projectId, { unset: [name] });
      setView(next);
      const fresh = await loadRevealed();
      setRevealed(fresh);
      setNote(`Removed custom override for ${name}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Fly is opt-in: a team that deploys by pushing never sees it. Adding a
  // FLY_API_TOKEN secret turns on the per-service deploy button.
  const usesFly = Boolean(revealed['FLY_API_TOKEN'] || view?.applied?.['FLY_API_TOKEN']);

  async function deployFly(group: ServiceGroup) {
    setDeployingRepo(group.repo);
    setError(null);
    setNote(null);
    try {
      const res = await api.deployToFly(projectId, group.repo);
      const summary = res.deployments.map((d) => `${d.app ?? shortRepo(d.repo)}: ${d.message}`).join(' • ');
      if (res.ok) {
        setNote(summary || `Deployed ${group.flyApp ?? group.service} to Fly.io.`);
      } else {
        setError(summary || 'Fly deployment failed.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeployingRepo(null);
    }
  }

  /**
   * Base URLs that still point at a remote host, but we know the matching
   * Live preview address (e.g. BaseURL__backadmin → this project's Live API).
   */
  const pendingLiveUrls = useMemo(() => {
    const byName = new Map<string, { liveUrl: string; liveService: string }>();
    for (const g of groups) {
      for (const r of g.rows) {
        if (!r.liveUrl || !r.liveService || byName.has(r.name)) continue;
        const current = (revealed[r.name] || '').replace(/\/$/, '');
        const target = r.liveUrl.replace(/\/$/, '');
        if (current && current === target) continue;
        byName.set(r.name, { liveUrl: r.liveUrl, liveService: r.liveService });
      }
    }
    return [...byName.entries()].map(([name, v]) => ({ name, ...v }));
  }, [groups, revealed]);

  /** Rewrite those remote base URLs to the Live preview addresses. */
  async function applyLiveUrls() {
    if (pendingLiveUrls.length === 0) return;
    const set = Object.fromEntries(pendingLiveUrls.map((f) => [f.name, f.liveUrl]));
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const next = await api.putEnvironmentVars(projectId, { set });
      setView(next);
      setRevealed((prev) => ({ ...prev, ...set }));
      setLiveAlerts(pendingLiveUrls.map((f) => `${f.name} → ${f.liveUrl}`));
      setNote(
        `Rewrote ${pendingLiveUrls.length} base URL${pendingLiveUrls.length === 1 ? '' : 's'} for Live`
        + (next.preview_restarted ? ' and restarted Live.' : '.'),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  /** Adds the ticked pasted keys; every other secret keeps its value. */
  async function saveBulk() {
    const set = Object.fromEntries(pasted.filter((p) => !skip.has(p.name)).map((p) => [p.name, p.value]));
    const count = Object.keys(set).length;
    if (count === 0) return;
    const replaced = pasted.filter((p) => !skip.has(p.name) && p.existing).length;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const next = await api.putEnvironmentVars(projectId, { set });
      setView(next);
      setRevealed((prev) => ({ ...prev, ...set }));
      setBulk('');
      setSkip(new Set());
      setAddingNew(false);
      setNote(`Added ${count} secret${count === 1 ? '' : 's'}${replaced ? ` (${replaced} replaced)` : ''}`
        + (next.preview_restarted ? ' and restarted Live.' : '.'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex items-center gap-1 border-b border-brand-border">
        {([['secrets', 'Secrets', KeyRound], ['database', 'Database', Database], ['runtimes', 'Runtimes', Boxes]] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" onClick={() => setTab(id)}
                  className={`h-9 px-3 -mb-px inline-flex items-center gap-1.5 text-[13px] border-b-2 transition-colors ${
                    tab === id ? 'border-brand-accent text-brand-text' : 'border-transparent text-brand-mute hover:text-brand-text'}`}>
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>
      {tab === 'database' ? <DatabasePanel projectId={projectId} />
        : tab === 'runtimes' ? <RuntimesPanel projectId={projectId} />
        : (<>
      {/* Top Filter Bar + Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[240px]">
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter Secrets by name, service, or file"
            className="w-full h-9 pl-3 pr-9 rounded-md border border-brand-border bg-[#17181f] text-[13px] text-brand-text placeholder:text-brand-mute focus:outline-none focus:border-brand-accent"
          />
          <Search
            size={14}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-brand-mute pointer-events-none"
          />
        </div>
        {pendingLiveUrls.length > 0 && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            loading={busy}
            onClick={() => void applyLiveUrls()}
            title="Rewrite these base URLs so Live apps call each other locally instead of remote hosts"
          >
            Point at Live ({pendingLiveUrls.length})
          </Button>
        )}
        <Button
          size="sm"
          variant="primary"
          icon={addingNew ? <X size={12} /> : <Plus size={12} />}
          onClick={() => {
            setAddingNew((v) => !v);
            setNewKey('');
            setNewVal('');
          }}
        >
          {addingNew ? 'Cancel' : 'New Secret'}
        </Button>
      </div>

      {liveAlerts.length > 0 && (
        <div className="rounded-md border border-brand-border bg-[#1c1d25] px-3.5 py-2.5 text-[12px] text-brand-mute space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-brand-text text-[12.5px]">
              Updated {liveAlerts.length} base URL{liveAlerts.length === 1 ? '' : 's'} to this project&apos;s Live preview
            </p>
            <button
              type="button"
              onClick={() => setLiveAlerts([])}
              className="text-brand-mute hover:text-brand-text p-0.5 rounded"
              title="Dismiss"
            >
              <X size={13} />
            </button>
          </div>
          <ul className="space-y-0.5 font-mono text-[11px]">
            {liveAlerts.map((line) => (
              <li key={line} className="truncate" title={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {liveAlerts.length === 0 && pendingLiveUrls.length > 0 && (
        <p className="text-[12px] text-brand-mute">
          {pendingLiveUrls.length} base URL{pendingLiveUrls.length === 1 ? '' : 's'} still point at remote hosts.
          {' '}Use <span className="text-brand-text">Point at Live</span> so preview apps talk to each other here.
        </p>
      )}

      {/* Service Filter Pills */}
      {groups.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setServiceFilter('all')}
            className={
              'h-6 px-2.5 rounded-full border text-[11.5px] inline-flex items-center gap-1.5 transition-colors ' +
              (serviceFilter === 'all'
                ? 'border-brand-accent/60 bg-brand-accent/15 text-brand-text'
                : 'border-brand-border text-brand-mute hover:text-brand-text')
            }
          >
            All services · {totalVars}
          </button>
          {groups.map((g) => (
            <button
              key={g.repo}
              type="button"
              onClick={() => setServiceFilter(serviceFilter === g.service ? 'all' : g.service)}
              className={
                'h-6 px-2.5 rounded-full border text-[11.5px] font-mono inline-flex items-center gap-1.5 transition-colors ' +
                (serviceFilter === g.service
                  ? 'border-brand-accent/60 bg-brand-accent/15 text-brand-text'
                  : 'border-brand-border text-brand-mute hover:text-brand-text')
              }
            >
              <Server size={10} className="text-brand-mute" />
              <span>{g.service}</span>
              <span className="font-sans text-brand-mute">· {g.rows.length}</span>
            </button>
          ))}
        </div>
      )}

      {error && <p className="text-[12.5px] text-brand-danger">{error}</p>}
      {note && <p className="text-[12.5px] text-brand-success">{note}</p>}

      {/* Inline "+ New Secret": one key, or several lines pasted like a .env */}
      {addingNew && (
        <div className="p-2.5 rounded-md border border-brand-accent/50 bg-[#1c1d26] space-y-2 animate-fade-up">
          <p className="text-[11.5px] text-brand-mute">
            Adding to{' '}
            <span className="font-mono text-brand-text">{serviceFilter === 'all' ? 'all services' : serviceFilter}</span>
            {' '}· paste several <code className="font-mono">KEY=value</code> lines to add them at once; the others stay as they are.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-[1fr_1.3fr_auto] gap-2">
            <input
              autoFocus
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text');
                if (text.includes('\n') || /^[^=\s]+=/.test(text.trim())) {
                  e.preventDefault();
                  setBulk(text);
                }
              }}
              placeholder="KEY_NAME, or paste a .env"
              spellCheck={false}
              className="h-9 px-3 rounded border border-brand-border bg-brand-ink font-mono text-[12.5px] text-brand-text focus:outline-none focus:border-brand-accent"
            />
            <input
              value={newVal}
              onChange={(e) => setNewVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newKey.trim() && newVal.trim() && !busy) {
                  void saveVar(newKey, newVal);
                }
              }}
              placeholder="Value (e.g. Server=…;Database=LOGINLAKUENTA_TEST;…)"
              spellCheck={false}
              className="h-9 px-3 rounded border border-brand-border bg-brand-ink font-mono text-[12.5px] text-brand-text focus:outline-none focus:border-brand-accent"
            />
            <Button
              size="sm"
              variant="primary"
              disabled={busy || !newKey.trim()}
              onClick={() => void saveVar(newKey, newVal)}
            >
              Add Secret
            </Button>
          </div>
          <textarea
            value={bulk}
            onChange={(e) => setBulk(e.target.value)}
            rows={bulk ? Math.min(8, bulk.split('\n').length + 1) : 2}
            spellCheck={false}
            placeholder={'DATABASE_URL=postgresql://…\nAPI_BASE_URL=https://…'}
            className="input w-full font-mono text-[12px] py-2 h-auto"
          />
          {pasted.length > 0 && (
            <div className="space-y-1">
              {pasted.map((p) => (
                <label key={p.name} className="flex items-center gap-2 text-[12px] min-w-0">
                  <input type="checkbox" checked={!skip.has(p.name)}
                         onChange={() => setSkip((prev) => {
                           const next = new Set(prev);
                           if (next.has(p.name)) next.delete(p.name); else next.add(p.name);
                           return next;
                         })} />
                  <span className="font-mono text-brand-text truncate">{p.name}</span>
                  {p.existing ? (
                    <span className="text-amber-300 truncate">
                      already set{p.existing.services.length ? ` in ${p.existing.services.join(', ')}` : ''}
                      {p.existing.masked ? ` (${p.existing.masked})` : ''} — will replace it
                    </span>
                  ) : (
                    <span className="text-brand-success">new</span>
                  )}
                </label>
              ))}
              <div className="flex items-center justify-end gap-2 pt-1">
                <Button size="sm" variant="ghost" onClick={() => { setBulk(''); setSkip(new Set()); }}>Clear</Button>
                <Button size="sm" variant="primary" loading={busy}
                        disabled={pasted.every((p) => skip.has(p.name))}
                        onClick={() => void saveBulk()}>
                  Add {pasted.filter((p) => !skip.has(p.name)).length} secrets
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Per-Service Secrets Sections */}
      {!view ? (
        <div className="py-8 text-center text-[13px] text-brand-mute">
          Loading secrets…
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="rounded-md border border-brand-border bg-[#17181f] px-4 py-8 text-center space-y-2">
          <p className="text-[13px] text-brand-mute">
            {filter.trim() || serviceFilter !== 'all'
              ? 'No secrets match this filter.'
              : 'No secrets detected yet.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredGroups.map((group) => (
            <section key={group.repo} className="space-y-2">
              {/* Service Header */}
              <div className="flex flex-wrap items-center gap-2 px-1">
                <Server size={13} className="text-brand-accent shrink-0" />
                <span className="font-mono text-[13px] font-semibold text-brand-text">
                  {group.service}
                </span>
                <Pill variant={ROLE_VARIANT[group.role] ?? 'neutral'}>{group.role}</Pill>
                {group.kind && (
                  <span className="text-[11px] font-mono text-brand-mute">{group.kind}</span>
                )}
                <span className="text-[11.5px] text-brand-mute">
                  · {group.rows.length} {group.rows.length === 1 ? 'variable' : 'variables'}
                </span>
                {group.flyApp && usesFly && (
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    <a
                      href={`https://${group.flyApp}.fly.dev`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-brand-violet/40 bg-brand-violet/10 text-[11px] font-mono text-brand-violet hover:bg-brand-violet/20"
                      title={`Fly.io app ${group.flyApp}${group.flyRegion ? ` (${group.flyRegion})` : ''}`}
                    >
                      <span>fly.io · {group.flyApp}</span>
                      {group.flyRegion && <span className="text-brand-mute">({group.flyRegion})</span>}
                      <ExternalLink size={10} />
                    </a>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Rocket size={12} />}
                      loading={deployingRepo === group.repo}
                      disabled={deployingRepo !== null}
                      onClick={() => void deployFly(group)}
                      title="Sync sealed Environment variables as Fly secrets and deploy this service to Fly.io"
                    >
                      Deploy &amp; sync to Fly
                    </Button>
                  </div>
                )}
              </div>

              {group.rows.length === 0 ? (
                <div className="rounded-md border border-white/[0.06] bg-[#1c1d25] px-3 py-2.5 text-[12px] text-brand-mute">
                  No environment variables detected in <code className="font-mono">{group.service}</code>.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {group.rows.map((row) => {
                    const cellId = `${group.service}:${row.name}`;
                    const isVisible = visibleKeys.has(row.name);
                    const isEditing = editingCell === cellId;
                    const rawVal = revealed[row.name];
                    const hasValue = Boolean(rawVal || row.masked);
                    const keyCopied = copiedId === `key:${cellId}`;
                    const valCopied = copiedId === `val:${cellId}`;

                    const isLiveServiceUrl = Boolean(row.liveUrl && row.liveService);
                    const onLiveAlready = Boolean(
                      isLiveServiceUrl
                      && rawVal
                      && rawVal.replace(/\/$/, '') === (row.liveUrl || '').replace(/\/$/, ''),
                    );
                    return (
                      <div
                        key={cellId}
                        className="grid grid-cols-1 md:grid-cols-[minmax(220px,1.1fr)_minmax(210px,0.95fr)_minmax(240px,1.2fr)] items-center rounded-md border border-white/[0.06] bg-[#1c1d25] hover:border-white/[0.12] transition-colors"
                      >
                        {/* Column 1: Copy + Variable Name */}
                        <div className="flex items-center gap-2.5 px-3 min-h-[40px] border-b md:border-b-0 md:border-r border-white/[0.06] min-w-0">
                          {isEditing ? (
                            <input
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !busy) void saveVar(editingName, editingVal, row.name);
                                if (e.key === 'Escape') { setEditingCell(null); setEditingName(''); }
                              }}
                              spellCheck={false}
                              title="Variable name"
                              className="h-7 w-full min-w-0 px-2 rounded border border-brand-accent bg-brand-ink font-mono text-[12.5px] font-medium text-brand-text focus:outline-none"
                            />
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => void copyText(`key:${cellId}`, row.name)}
                                title="Copy variable name"
                                className="text-brand-mute hover:text-brand-text shrink-0 p-0.5 rounded"
                              >
                                {keyCopied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => void startEdit(cellId, row.name)}
                                title="Click to edit name and value"
                                className="font-mono text-[12.5px] font-medium text-brand-text truncate select-all text-left hover:text-brand-accent min-w-0"
                              >
                                {row.name}
                              </button>
                            </>
                          )}
                        </div>

                        {/* Column 2: Service + File Path */}
                        <div className="flex items-center gap-1.5 px-3 min-h-[40px] border-b md:border-b-0 md:border-r border-white/[0.06] min-w-0 text-[11.5px]">
                          <span className="px-1.5 py-0.5 rounded bg-brand-accent/15 border border-brand-accent/30 font-mono text-[11px] text-brand-text shrink-0">
                            {row.service}
                          </span>
                          <FileCode2 size={12} className="text-brand-mute shrink-0" />
                          <code
                            className="font-mono text-[11px] text-brand-mute truncate"
                            title={`${row.service} · ${row.file}`}
                          >
                            {row.file}
                          </code>
                          {isLiveServiceUrl && (
                            <span
                              title={
                                onLiveAlready
                                  ? `Already using Live preview for ${row.liveService}: ${row.liveUrl}`
                                  : `Remote value — Live preview would use ${row.liveService}: ${row.liveUrl}`
                              }
                              className="ml-auto text-[11px] text-brand-mute truncate max-w-[160px] shrink-0"
                            >
                              {onLiveAlready ? 'on Live' : '→ Live'} · {row.liveService}
                            </span>
                          )}
                          {!isLiveServiceUrl && row.sharedWith.length > 0 && (
                            <span
                              title={`Also used by: ${row.sharedWith.join(', ')}`}
                              className="ml-auto inline-flex items-center gap-1 text-[10.5px] text-brand-mute shrink-0"
                            >
                              <Link2 size={12} />
                            </span>
                          )}
                        </div>

                        {/* Column 3: Copy + Value + Eye + ⋮ Menu */}
                        <div className="relative flex items-center gap-2 px-3 min-h-[40px] min-w-0">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5 w-full py-1">
                              <input
                                autoFocus
                                value={editingVal}
                                onChange={(e) => setEditingVal(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !busy) void saveVar(editingName, editingVal, row.name);
                                  if (e.key === 'Escape') { setEditingCell(null); setEditingName(''); }
                                }}
                                placeholder="Enter value…"
                                spellCheck={false}
                                className="h-7 flex-1 min-w-0 px-2 rounded border border-brand-accent bg-brand-ink font-mono text-[12px] text-brand-text focus:outline-none"
                              />
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={busy || !editingName.trim()}
                                onClick={() => void saveVar(editingName, editingVal, row.name)}
                              >
                                Save
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => { setEditingCell(null); setEditingName(''); }}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={!hasValue}
                                onClick={() => void copyValue(cellId, row.name)}
                                title={hasValue ? 'Copy value' : 'No value set yet'}
                                className="text-brand-mute hover:text-brand-text disabled:opacity-30 shrink-0 p-0.5 rounded"
                              >
                                {valCopied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                              </button>

                              {hasValue ? (
                                <button
                                  type="button"
                                  onClick={() => void startEdit(cellId, row.name)}
                                  title={
                                    isLiveServiceUrl && row.liveUrl
                                      ? `${onLiveAlready ? 'Live preview URL' : 'Would become'}: ${row.liveUrl}`
                                      : 'Click to edit value'
                                  }
                                  className={
                                    'text-left font-mono truncate flex-1 min-w-0 ' +
                                    (isVisible
                                      ? 'text-[12px] text-brand-text'
                                      : 'text-[14px] tracking-[0.18em] text-brand-mute hover:text-brand-text')
                                  }
                                >
                                  {isVisible ? (rawVal ?? row.masked ?? '') : '••••••••'}
                                  {isLiveServiceUrl && isVisible && row.liveUrl && !onLiveAlready ? (
                                    <span className="block text-[10.5px] text-brand-mute tracking-normal truncate">
                                      Live would use {row.liveUrl}
                                    </span>
                                  ) : null}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void startEdit(cellId, row.name)}
                                  className="text-left text-[11.5px] italic text-brand-mute/70 hover:text-brand-accent truncate flex-1 min-w-0"
                                >
                                  optional (not set) — click to set
                                </button>
                              )}

                              <div className="ml-auto flex items-center gap-1 shrink-0">
                                {hasValue && (
                                  <button
                                    type="button"
                                    onClick={() => void toggleReveal(row.name)}
                                    title={isVisible ? 'Hide value' : 'Reveal value'}
                                    className="p-1.5 rounded text-brand-mute hover:text-brand-text hover:bg-white/[0.05]"
                                  >
                                    {isVisible ? <EyeOff size={14} /> : <Eye size={14} />}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenu((cur) => (cur === cellId ? null : cellId));
                                  }}
                                  title="More actions"
                                  className="p-1.5 rounded text-brand-mute hover:text-brand-text hover:bg-white/[0.05]"
                                >
                                  <MoreVertical size={14} />
                                </button>
                              </div>

                              {openMenu === cellId && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute right-2 top-9 z-30 w-52 rounded-md border border-brand-border bg-brand-panel-raised shadow-elev-2 py-1 text-[12.5px]"
                                >
                                  <button
                                    type="button"
                                    onClick={() => void startEdit(cellId, row.name)}
                                    className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-brand-text hover:bg-white/[0.06]"
                                  >
                                    <Pencil size={12} className="text-brand-mute" /> {hasValue ? 'Edit value' : 'Set value'}
                                  </button>
                                  {isLiveServiceUrl && row.liveUrl && !onLiveAlready && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenu(null);
                                        void saveVar(row.name, row.liveUrl!);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-brand-text hover:bg-white/[0.06]"
                                      title={row.liveUrl}
                                    >
                                      Point this at Live
                                    </button>
                                  )}
                                  {hasValue && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenu(null);
                                        void copyValue(cellId, row.name);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-brand-text hover:bg-white/[0.06]"
                                    >
                                      <Copy size={12} className="text-brand-mute" /> Copy value
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => void deleteVar(row.name)}
                                    className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-brand-danger hover:bg-white/[0.06]"
                                  >
                                    <Trash2 size={12} /> Clear override
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      </>)}
    </div>
  );
}
