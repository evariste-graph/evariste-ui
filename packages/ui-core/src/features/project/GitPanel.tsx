/**
 * Git tab: manage attached repos, switch branches for Chat / Graph / Live,
 * inspect each branch's latest commits, and commit / push / pull / discard.
 *
 * Designed for calm visual hierarchy:
 *  - Each repo starts as one clean, spacious row (identity, status, active branch, sync).
 *  - Expanding a repo reveals uncommitted changes, a crisp responsive branch list,
 *    and quiet Graph/Live pin overrides + detach controls.
 *  - Bulk controls stay single-row until a branch is picked or a repo has edits.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  ChevronRight,
  GitBranch,
  GitCommitHorizontal,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Undo2,
  Unplug,
  X,
} from 'lucide-react';

import {
  useApi,
  type GitBranch as Branch,
  type GitMoveResult,
  type GitView,
  type Repo,
  type RepoGit,
} from '../../api/client';
import { useCoreHost } from '../../ports';
import { Button } from '../../ui/Button';
import { SelectBox, useSelection } from './Bulk';
import { repoColor } from './GraphSide';
import { ago, branchOf, reloadGit, shortRepo, shortSha, useGit } from './useGit';

export function GitPanel({ projectId, projectName, attached, onReposChange }: {
  projectId: string;
  projectName: string;
  /** The project's repos as the project lists them (ids, provider, last scan). */
  attached: Repo[];
  onReposChange: () => void;
}) {
  const api = useApi();
  const { isLocalMode, renderRepoPicker } = useCoreHost();
  const git = useGit(projectId);
  const { state, busy, error, result } = git;
  const repos = state?.repos ?? [];
  const names = useMemo(() => repos.map((r) => r.repo), [repos]);
  const [expanded, setExpanded] = useExpanded(projectId);
  const pick = useSelection(names);
  const [adding, setAdding] = useState(!isLocalMode && Boolean(renderRepoPicker) && attached.length === 0);
  const [detaching, setDetaching] = useState<string | null>(null);
  const [repoError, setRepoError] = useState<string | null>(null);

  const byName = useMemo(
    () => new Map(attached.map((r) => [r.name.toLowerCase(), r])),
    [attached],
  );
  // Attached but not checked out yet (still importing, or the clone failed).
  const waiting = useMemo(
    () => attached.filter((r) => !names.some((n) => n.toLowerCase() === r.name.toLowerCase())),
    [attached, names],
  );

  const detach = useCallback(async (repoNames: string[]) => {
    const rows = repoNames.map((n) => byName.get(n.toLowerCase())).filter((r): r is Repo => !!r);
    if (rows.length === 0) return;
    const what = rows.length === 1 ? rows[0]!.name : `${rows.length} repos`;
    if (!window.confirm(`Detach ${what} from this project? Scan history is kept.`)) return;
    setDetaching(rows.map((r) => r.id).join(','));
    setRepoError(null);
    try {
      for (const r of rows) await api.detachRepoFromProject(projectId, r.id);
      pick.clear();
      onReposChange();
      reloadGit(projectId);
    } catch (e) {
      setRepoError(e instanceof Error ? e.message : String(e));
    } finally {
      setDetaching(null);
    }
  }, [api, byName, onReposChange, pick, projectId]);

  const toggleOpen = useCallback((repoName: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(repoName)) next.delete(repoName);
      else next.add(repoName);
      return next;
    });
  }, [setExpanded]);

  // Ticked repos, or all of them when none is ticked.
  const targets = pick.selected.length ? pick.selected : null;
  const switchMany = async (b: string, create: boolean, views: GitView[]) => {
    if (!targets) { await git.switchTo(b, null, { create, views }); return; }
    for (const name of targets) await git.switchTo(b, name, { create, views });
  };
  const pullMany = async () => {
    if (!targets) { await git.pull(null); return; }
    for (const name of targets) await git.pull(name);
  };
  const runMany = async (one: (name: string | null) => Promise<unknown>) => {
    if (!targets) { await one(null); return; }
    for (const name of targets) await one(name);
  };

  const fetchedAt = repos.length ? Math.min(...repos.map((r) => r.fetched_at ?? 0)) : 0;
  const sortedNames = useMemo(() => [...names].sort(), [names]);

  if (!state && attached.length > 0) {
    return error
      ? <p className="text-[13px] text-brand-danger">{error}</p>
      : <p className="text-[13px] text-brand-mute">Reading repositories…</p>;
  }

  const anyOpen = repos.some((r) => expanded.has(r.repo));

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h3 className="section-head !mb-0">Git</h3>
          <span className="inline-flex items-center h-5 px-2 rounded-full border border-brand-border/80 bg-white/[0.03] font-mono text-[11px] text-brand-mute tabular-nums">
            {attached.length} {attached.length === 1 ? 'repo' : 'repos'}
          </span>
          {!isLocalMode && (
            <Button
              variant={adding ? 'ghost' : 'secondary'}
              size="sm"
              icon={adding ? <X size={12} /> : <Plus size={12} />}
              onClick={() => setAdding((v) => !v)}
            >
              {adding ? 'Close' : 'Add repo'}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px] text-brand-mute">
          {repos.length > 1 && (
            <button
              type="button"
              className="px-2.5 h-7 rounded-md hover:bg-white/[0.04] hover:text-brand-text transition-colors"
              onClick={() => setExpanded(anyOpen ? new Set() : new Set(names))}
            >
              {anyOpen ? 'Collapse all' : 'Expand all'}
            </button>
          )}
          <span className="text-[11.5px] text-brand-mute/75">Synced {ago(fetchedAt || null)}</span>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void git.load(true)}>
            <RefreshCw size={12} className={`mr-1 ${busy === 'fetch' ? 'animate-spin' : ''}`} /> Fetch
          </Button>
        </div>
      </header>

      {!isLocalMode && renderRepoPicker && adding && (
        <section className="surface p-4 space-y-2.5 animate-fade-up">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium text-brand-text">Add from GitHub or Bitbucket</span>
            {attached.length > 0 && (
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="text-[11.5px] text-brand-mute hover:text-brand-text"
              >
                Done
              </button>
            )}
          </div>
          {renderRepoPicker({
            projectId,
            projectName,
            autoFocus: true,
            onLoaded: () => { onReposChange(); reloadGit(projectId); },
          })}
        </section>
      )}

      {repoError && <p className="text-[13px] text-brand-danger">{repoError}</p>}

      <AllRepos
        repos={targets ? repos.filter((r) => targets.includes(r.repo)) : repos}
        totalRepos={repos.length}
        allSelected={pick.all}
        selectedCount={pick.selected.length}
        onToggleAll={pick.toggleAll}
        onClearSelection={pick.clear}
        onDetachSelected={!isLocalMode && pick.selected.length > 0 ? () => void detach(pick.selected) : undefined}
        detaching={detaching !== null}
        busy={busy}
        onSwitch={(b, create, views) => void switchMany(b, create, views)}
        onPull={() => void pullMany()}
        onCommit={(message) => void runMany((name) => git.commit(message, name))}
        onPush={() => void runMany((name) => git.push(name))}
        onDiscard={() => {
          const what = targets ? `${targets.length} repos` : 'every repo';
          if (window.confirm(`Discard uncommitted changes in ${what}? New files are removed.`)) {
            void runMany((name) => git.discard(name));
          }
        }}
      />

      {busy && busy !== 'load' && busy !== 'fetch' && (
        <div className="rounded-xl border border-brand-accent/30 bg-brand-accent/10 px-4 py-2.5 text-[12.5px] text-brand-text flex items-center gap-2.5">
          <RefreshCw size={13} className="animate-spin text-brand-violet shrink-0" />
          <span>
            {busy.startsWith('commit') ? 'Committing changes'
              : busy.startsWith('push') ? 'Pushing to remote'
              : busy.startsWith('discard') ? 'Discarding changes'
              : 'Switching branch'} — updating graph and verifying routes…
          </span>
        </div>
      )}

      {error && <p className="text-[13px] text-brand-danger">{error}</p>}
      {result && <CheckBanner result={result} onClose={git.clearResult} />}

      {(repos.length > 0 || waiting.length > 0) && (
        <div className="surface overflow-hidden divide-y divide-brand-border/70">
          {repos.map((repo) => (
            <RepoCard
              key={repo.repo}
              repo={repo}
              color={repoColor(repo.repo, sortedNames)}
              selectable={repos.length > 1}
              selected={pick.has(repo.repo)}
              onSelect={pick.toggle}
              detaching={detaching !== null}
              canDetach={!isLocalMode && byName.has(repo.repo.toLowerCase())}
              onDetach={detach}
              busy={busy}
              open={expanded.has(repo.repo)}
              onToggle={toggleOpen}
              onSwitch={git.switchTo}
              onShow={git.show}
              onPull={git.pull}
              onCommit={git.commit}
              onPush={git.push}
              onDiscard={git.discard}
            />
          ))}

          {waiting.map((r) => (
            <div key={r.id} className="px-4 py-3.5 flex flex-wrap items-center gap-3 text-[12.5px]">
              <span className="font-medium text-brand-text">{shortRepo(r.name)}</span>
              <span className="text-brand-mute flex-1 min-w-[200px]">
                {busy === 'load' || busy === 'fetch'
                  ? 'Importing checkout…'
                  : r.last_scanned_at
                    ? 'Not checked out yet — click Fetch'
                    : (
                      <>
                        Clone refused by GitHub — accept{' '}
                        <a
                          href="https://github.com/settings/installations"
                          target="_blank"
                          rel="noreferrer"
                          className="text-brand-violet underline"
                        >
                          Contents permission
                        </a>{' '}
                        on {r.name.split('/')[0]}, then click Fetch
                      </>
                    )}
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon={<Unplug size={12} />}
                disabled={detaching !== null}
                onClick={() => void detach([r.name])}
              >
                Detach
              </Button>
            </div>
          ))}
        </div>
      )}

      {attached.length === 0 && !adding && (
        <div className="surface p-8 text-center space-y-2.5">
          {isLocalMode ? (
            <p className="text-[13px] text-brand-mute">
              Local workspace mode — start the server with <code className="font-mono text-brand-text">evariste up .</code> or set <code className="font-mono text-brand-text">EVARISTE_LOCAL_REPO_PATH</code> to scan your local repository on disk.
            </p>
          ) : (
            <>
              <p className="text-[13px] text-brand-mute">No repositories attached to this project yet.</p>
              <Button size="sm" variant="secondary" icon={<Plus size={12} />} onClick={() => setAdding(true)}>
                Add repo
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Which repos are expanded, remembered per project. Defaults to collapsed for a calm overview. */
function useExpanded(projectId: string) {
  const key = `ev.git.open.${projectId}`;
  const [expanded, setRaw] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as string[]); } catch { return new Set(); }
  });
  const set = useCallback((next: Set<string> | ((prev: Set<string>) => Set<string>)) => {
    setRaw((prev) => {
      const value = typeof next === 'function' ? next(prev) : next;
      try { localStorage.setItem(key, JSON.stringify([...value])); } catch { /* ignore */ }
      return value;
    });
  }, [key]);
  return [expanded, set] as const;
}

/** The views a chat change carries along: those that follow the chat. */
export function chatViews(repo: RepoGit): GitView[] {
  return ['chat', ...(repo.graph_pin ? [] : ['graph' as const]), ...(repo.live_pin ? [] : ['live' as const])];
}

const VIEW_LABEL: Record<GitView, string> = { chat: 'Chat', graph: 'Graph', live: 'Live' };

/** Three clean pills: which of Chat, Graph and Live a branch switch applies to. */
function ViewToggles({ value, onChange }: { value: GitView[]; onChange: (v: GitView[]) => void }) {
  return (
    <span className="inline-flex rounded-lg border border-brand-border/80 bg-brand-ink/80 p-0.5 gap-0.5">
      {(['chat', 'graph', 'live'] as const).map((v) => {
        const on = value.includes(v);
        return (
          <button
            key={v}
            type="button"
            onClick={() => onChange(on ? value.filter((x) => x !== v) : [...value, v])}
            className={`h-6 px-2 rounded-md text-[11.5px] inline-flex items-center gap-1 transition-colors ${
              on ? 'bg-brand-accent/20 text-brand-text font-medium' : 'text-brand-mute hover:text-brand-text'
            }`}
          >
            {on && <Check size={10} className="text-brand-violet" />}
            {VIEW_LABEL[v]}
          </button>
        );
      })}
    </span>
  );
}

/** Sleek multi-repo toolbar: quiet single line until a branch is chosen or changes exist. */
function AllRepos({
  repos,
  totalRepos,
  allSelected,
  selectedCount,
  onToggleAll,
  onClearSelection,
  onDetachSelected,
  detaching,
  busy,
  onSwitch,
  onPull,
  onCommit,
  onPush,
  onDiscard,
}: {
  repos: RepoGit[];
  totalRepos: number;
  allSelected: boolean;
  selectedCount: number;
  onToggleAll: () => void;
  onClearSelection: () => void;
  onDetachSelected?: () => void;
  detaching?: boolean;
  busy: string | null;
  onSwitch: (branch: string, create: boolean, views: GitView[]) => void;
  onPull: () => void;
  onCommit: (message: string) => void;
  onPush: () => void;
  onDiscard: () => void;
}) {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [create, setCreate] = useState(false);
  const [views, setViews] = useState<GitView[]>(['chat', 'graph', 'live']);

  const shared = useMemo(() => {
    const count = new Map<string, number>();
    for (const r of repos) for (const b of r.branches) count.set(b.name, (count.get(b.name) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [repos]);

  const sharedItems = useMemo<BranchItem[]>(() => {
    const latest = new Map<string, number>();
    for (const r of repos) for (const b of r.branches) {
      const t = b.commits[0]?.at ?? 0;
      if (t > (latest.get(b.name) ?? 0)) latest.set(b.name, t);
    }
    return shared.map(([n, c]) => ({ value: n, name: n, note: `${c}/${repos.length}`, at: latest.get(n) ?? null }));
  }, [shared, repos]);

  const trimmed = name.trim();
  const have = shared.find(([n]) => n === trimmed)?.[1] ?? 0;
  const behind = repos.reduce((n, r) => n + (r.branches.find((b) => b.current)?.behind ?? 0), 0);
  const ahead = repos.reduce((n, r) => n + (r.branches.find((b) => b.current)?.ahead ?? 0), 0);
  const dirty = repos.some((r) => r.dirty);
  const dirtyCount = repos.filter((r) => r.dirty).length;

  if (totalRepos < 2 && selectedCount === 0) return null;

  const scopeLabel = selectedCount > 0 ? `${selectedCount} selected` : `All ${totalRepos}`;

  return (
    <section className="surface px-3.5 py-2.5 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[12px] text-brand-mute hover:text-brand-text">
          <SelectBox
            checked={allSelected}
            mixed={!allSelected && selectedCount > 0}
            onChange={onToggleAll}
            label="Select every repo"
          />
          <span className={selectedCount > 0 ? 'font-medium text-brand-text' : ''}>{scopeLabel}</span>
        </label>

        {selectedCount > 0 && (
          <button
            type="button"
            onClick={onClearSelection}
            className="text-[11.5px] text-brand-mute hover:text-brand-text"
          >
            Clear
          </button>
        )}

        <div className="h-4 w-px bg-brand-border/70 hidden sm:block" />

        <BranchSearch
          items={sharedItems}
          value={trimmed}
          onPick={setName}
          onCreate={(n) => { setName(n); setCreate(true); }}
          createFrom="default branch"
          className="h-7 flex-1 min-w-[170px] max-w-[260px] px-2.5 rounded-lg border border-brand-border/80 bg-brand-ink/80 font-mono text-[12px] text-brand-text hover:border-brand-border transition-colors"
        >
          <GitBranch size={12} className="flex-shrink-0 text-brand-mute" />
          <span className={`truncate ${trimmed ? '' : 'text-brand-mute font-sans'}`}>
            {trimmed || 'Switch branch across repos…'}
          </span>
          {trimmed && (
            <span className="ml-1 text-[10.5px] text-brand-mute flex-shrink-0">
              {have}/{repos.length}
            </span>
          )}
        </BranchSearch>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={behind > 0 ? 'secondary' : 'ghost'}
            disabled={busy !== null}
            onClick={onPull}
            title="Pull latest from origin"
          >
            <ArrowDownToLine size={12} className="mr-1" />
            Pull{behind > 0 ? ` · ${behind}` : ''}
          </Button>
          <Button
            size="sm"
            variant={ahead > 0 ? 'secondary' : 'ghost'}
            disabled={busy !== null}
            onClick={onPush}
            title="Push current branch to origin"
          >
            <ArrowUpFromLine size={12} className="mr-1" />
            Push{ahead > 0 ? ` · ${ahead}` : ''}
          </Button>
          {selectedCount > 0 && onDetachSelected && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy !== null || detaching}
              onClick={onDetachSelected}
              title="Detach selected repos from this project"
            >
              <Unplug size={12} className="mr-1" /> Detach
            </Button>
          )}
        </div>
      </div>

      {/* Progressive disclosure: only show view targets & confirm once a branch is chosen */}
      {trimmed && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-brand-border/60 animate-fade-up">
          <span className="text-[11.5px] text-brand-mute">Apply to</span>
          <ViewToggles value={views} onChange={setViews} />
          {have < repos.length && (
            <button
              type="button"
              onClick={() => setCreate((v) => !v)}
              title="Create branch from default where a repo does not have it yet"
              className={
                'h-7 px-2.5 rounded-lg border text-[11.5px] inline-flex items-center gap-1.5 transition-colors ' +
                (create
                  ? 'border-brand-accent/60 bg-brand-accent/15 text-brand-text'
                  : 'border-brand-border/80 bg-brand-ink text-brand-mute hover:text-brand-text')
              }
            >
              {create && <Check size={11} className="text-brand-violet" />}
              Create missing
            </button>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => { setName(''); setCreate(false); }}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={busy !== null || views.length === 0 || (have === 0 && !create)}
              onClick={() => { onSwitch(trimmed, create, views); setName(''); }}
            >
              Switch
            </Button>
          </div>
        </div>
      )}

      {/* Contextual Commit & Discard row — only when dirty */}
      {dirty && (
        <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.04] px-3 py-2 flex flex-wrap items-center gap-2">
          <Chip tone="amber">{dirtyCount} uncommitted</Chip>
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && message.trim() && busy === null) {
                onCommit(message.trim());
                setMessage('');
              }
            }}
            placeholder="Commit message…"
            disabled={busy !== null}
            className="h-7 flex-1 min-w-[180px] px-2.5 rounded-md border border-brand-border bg-brand-ink text-[12px] text-brand-text focus:outline-none focus:border-brand-accent"
          />
          <Button
            size="sm"
            disabled={busy !== null || !message.trim()}
            onClick={() => { onCommit(message.trim()); setMessage(''); }}
          >
            Commit
          </Button>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={onDiscard} title="Discard uncommitted changes">
            <Undo2 size={12} className="mr-1" /> Discard
          </Button>
        </div>
      )}
    </section>
  );
}

/** Compact feedback banner after a branch move, pull, commit or push. */
function CheckBanner({ result, onClose }: { result: GitMoveResult; onClose: () => void }) {
  const { check } = result;
  const clean = check ? check.new_unmatched.length === 0 : true;
  const failed = result.repos.some((r) => !r.ok);
  const delta = check?.before && check.after ? check.after.nodes - check.before.nodes : 0;
  const tone = clean && !failed ? '#34d399' : '#fbbf24';
  return (
    <section
      className="rounded-xl border px-4 py-3 space-y-2 animate-fade-up"
      style={{ borderColor: `${tone}44`, background: `${tone}0a` }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-brand-text flex items-center gap-2">
          <Sparkles size={14} style={{ color: tone }} />
          {check
            ? clean
              ? 'Graph updated — every frontend call matches a backend route.'
              : `Graph updated — ${check.new_unmatched.length} unmatched frontend ${check.new_unmatched.length === 1 ? 'call' : 'calls'}.`
            : result.preview_restarted ? 'Live preview restarted on the new branch.'
            : 'Branch state updated.'}
        </p>
        <button type="button" onClick={onClose} className="text-[12px] text-brand-mute hover:text-brand-text">
          Dismiss
        </button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
        {result.repos.map((r) => (
          <span key={r.repo} className="inline-flex items-center gap-1.5">
            {r.ok ? <Check size={12} className="text-emerald-400" /> : <AlertTriangle size={12} className="text-amber-300" />}
            <span className="text-brand-text">{shortRepo(r.repo)}</span>
            <span className="text-brand-mute">{r.message || r.branch}</span>
          </span>
        ))}
      </div>
      {check?.after && (
        <p className="text-[11.5px] text-brand-mute">
          {check.after.nodes.toLocaleString()} nodes
          {delta ? ` (${delta > 0 ? '+' : ''}${delta})` : ''} · {check.after.routes} routes · {check.after.calls} calls linked
          {result.preview_restarted ? ' · Live restarted' : ''}
        </p>
      )}
      {check && check.new_unmatched.length > 0 && (
        <ul className="text-[12px] font-mono space-y-0.5 pt-1">
          {check.new_unmatched.map((u) => (
            <li key={`${u.from}:${u.line}`} className="text-amber-200">
              {u.method ?? 'GET'} {u.url}{' '}
              <span className="text-brand-mute">
                · {shortRepo(u.repo)} {u.from.split('.').pop()}{u.line ? `:${u.line}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Files this checkout has not committed, and the message that keeps them. */
function WorkingTree({ repo, disabled, onCommit, onDiscard }: {
  repo: RepoGit;
  disabled: boolean;
  onCommit: (message: string) => void;
  onDiscard: () => void;
}) {
  const [message, setMessage] = useState('');
  const files = repo.changes ?? [];
  if (files.length === 0) return null;
  const statusTone = (st: string) => (
    st.includes('D') ? 'text-rose-400'
      : st.includes('A') || st.includes('?') ? 'text-emerald-400'
        : 'text-amber-300'
  );
  return (
    <div className="mb-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.03] p-3 space-y-2.5">
      <div className="flex items-center justify-between text-[11px] font-medium text-amber-300/90">
        <span>Uncommitted changes · {files.length} {files.length === 1 ? 'file' : 'files'}</span>
      </div>
      <ul className="font-mono text-[11.5px] space-y-0.5 max-h-36 overflow-y-auto">
        {files.map((f) => (
          <li key={`${f.status}:${f.path}`} className="flex gap-2 min-w-0 py-0.5">
            <span className={`w-5 flex-shrink-0 font-semibold ${statusTone(f.status)}`}>{f.status}</span>
            <span className="truncate text-brand-text/90">{f.path}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && message.trim() && !disabled) {
              onCommit(message.trim());
              setMessage('');
            }
          }}
          placeholder="Commit message…"
          className="h-8 flex-1 min-w-[12rem] px-3 rounded-lg border border-brand-border bg-brand-ink text-[12.5px] text-brand-text focus:outline-none focus:border-brand-accent"
        />
        <Button
          size="sm"
          disabled={disabled || !message.trim()}
          onClick={() => { onCommit(message.trim()); setMessage(''); }}
        >
          Commit
        </Button>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={onDiscard}>
          <Undo2 size={12} className="mr-1" /> Discard
        </Button>
      </div>
    </div>
  );
}

/**
 * Memoized single-repo row. Keeps the collapsed view calm and spacious:
 * identity + status on the left, branch switcher + sync + expand on the right.
 */
const RepoCard = memo(function RepoCard({
  repo,
  color,
  busy,
  open,
  onToggle,
  onSwitch,
  onShow,
  onPull,
  onCommit,
  onPush,
  onDiscard,
  selectable,
  selected,
  onSelect,
  detaching,
  canDetach,
  onDetach,
}: {
  repo: RepoGit;
  color: string;
  selectable: boolean;
  selected: boolean;
  onSelect: (repoName: string) => void;
  detaching: boolean;
  canDetach: boolean;
  onDetach: (repoNames: string[]) => Promise<void>;
  busy: string | null;
  open: boolean;
  onToggle: (repoName: string) => void;
  onSwitch: (branch: string, repo: string | null, opts?: { views?: GitView[]; create?: boolean }) => Promise<unknown>;
  onShow: (view: 'graph' | 'live', branch: string | null, repo: string | null) => Promise<unknown>;
  onPull: (repo: string | null) => Promise<unknown>;
  onCommit: (message: string, repo: string | null) => Promise<unknown>;
  onPush: (repo: string | null) => Promise<unknown>;
  onDiscard: (repo: string | null) => Promise<unknown>;
}) {
  const here = repo.branches.find((b) => b.current);
  const disabled = busy !== null;
  const slash = repo.repo.indexOf('/');
  const owner = slash > 0 ? repo.repo.slice(0, slash) : '';
  const name = slash > 0 ? repo.repo.slice(slash + 1) : repo.repo;
  const dirtyCount = repo.changes?.length ?? 0;
  const pinnedNotes = [
    repo.graph_pin ? `Graph: ${repo.graph_pin}` : null,
    repo.live_pin ? `Live: ${repo.live_pin}` : null,
  ].filter(Boolean) as string[];

  return (
    <div className={selected ? 'bg-brand-accent/[0.05]' : 'hover:bg-white/[0.015] transition-colors'}>
      {/* Single clean primary row */}
      <div className="px-4 py-3.5 flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {selectable && (
            <SelectBox
              checked={selected}
              onChange={() => onSelect(repo.repo)}
              label={`Select ${shortRepo(repo.repo)}`}
            />
          )}

          <button
            type="button"
            onClick={() => onToggle(repo.repo)}
            aria-expanded={open}
            className="inline-flex items-center gap-2.5 min-w-0 text-left group"
          >
            <span className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/[0.06]" style={{ background: color }} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[13.5px] font-medium text-brand-text truncate group-hover:text-white transition-colors" title={repo.repo}>
                  {name}
                </span>
                {owner && (
                  <span className="text-[11.5px] text-brand-mute/70 truncate hidden sm:inline">
                    {owner}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-brand-mute">
                {repo.sha && (
                  <code className="font-mono text-brand-mute/85">{shortSha(repo.sha)}</code>
                )}
                {here?.commits[0] && (
                  <span className="truncate max-w-[260px] text-brand-mute/80 hidden md:inline">
                    {here.commits[0].subject}
                  </span>
                )}
                {pinnedNotes.length > 0 && (
                  <span className="text-brand-violet/90">{pinnedNotes.join(' · ')}</span>
                )}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {repo.dirty && (
              <Chip tone="amber">{dirtyCount > 0 ? `${dirtyCount} dirty` : 'dirty'}</Chip>
            )}
            {here && here.ahead > 0 && <Chip tone="violet">{here.ahead}↑</Chip>}
            {here && here.behind > 0 && <Chip tone="sky">{here.behind}↓</Chip>}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="w-[185px]">
            <ViewPicker
              repo={repo}
              view="chat"
              label={false}
              disabled={disabled}
              onPick={(b) => b && void onSwitch(b, repo.repo, { views: chatViews(repo) })}
              onCreate={(b) => void onSwitch(b, repo.repo, { views: chatViews(repo), create: true })}
            />
          </div>

          {here && here.behind > 0 && (
            <Button
              size="sm"
              variant="secondary"
              disabled={disabled}
              onClick={() => void onPull(repo.repo)}
              title={`Pull ${here.behind} incoming commits`}
            >
              <ArrowDownToLine size={12} className="mr-1" /> Pull
            </Button>
          )}

          {here && here.ahead > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={disabled}
              onClick={() => void onPush(repo.repo)}
              title={`Push ${here.ahead} outgoing commits to origin`}
            >
              <ArrowUpFromLine size={12} className="mr-1" /> Push · {here.ahead}
            </Button>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={() => void onPush(repo.repo)}
              title="Push branch to origin"
              className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-brand-mute hover:text-brand-text hover:bg-white/[0.05] disabled:opacity-40 transition-colors"
            >
              <ArrowUpFromLine size={13} />
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggle(repo.repo)}
            aria-expanded={open}
            title={open ? 'Hide branches & settings' : 'Show branches & settings'}
            className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-[11.5px] text-brand-mute hover:text-brand-text hover:bg-white/[0.05] transition-colors"
          >
            <GitBranch size={12} />
            <span className="tabular-nums">{repo.branches.length}</span>
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        </div>
      </div>

      {/* Expanded drawer: working tree + clean branch list + view overrides & detach */}
      {open && (
        <div className="px-4 py-4 bg-brand-ink/45 border-t border-brand-border/60 space-y-3.5">
          <WorkingTree
            repo={repo}
            disabled={disabled}
            onCommit={(message) => void onCommit(message, repo.repo)}
            onDiscard={() => {
              if (window.confirm(`Discard uncommitted changes in ${shortRepo(repo.repo)}? New files are removed.`)) {
                void onDiscard(repo.repo);
              }
            }}
          />

          <BranchLanes
            repo={repo}
            disabled={disabled}
            onApply={(branch, views) => void onSwitch(branch, repo.repo, { views })}
          />

          {/* Quiet footer: view pin overrides + detach */}
          <div className="pt-3 border-t border-brand-border/50 flex flex-wrap items-center gap-2 text-[11.5px]">
            <span className="text-brand-mute/75 mr-1">Views</span>
            <ViewPicker
              repo={repo}
              view="graph"
              compact
              disabled={disabled}
              onPick={(b) => void onShow('graph', b, repo.repo)}
            />
            <ViewPicker
              repo={repo}
              view="live"
              compact
              disabled={disabled}
              onPick={(b) => void onShow('live', b, repo.repo)}
            />
            {canDetach && (
              <button
                type="button"
                onClick={() => void onDetach([repo.repo])}
                disabled={detaching}
                className="ml-auto inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-brand-mute hover:text-brand-danger hover:bg-brand-danger/10 disabled:opacity-40 transition-colors"
              >
                <Unplug size={12} /> Detach repo
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

/** Graph, chat and Live of one repo as an aligned list, one line each. */
export function ViewList({ repo, disabled, onChat, onShow, order = ['chat', 'graph', 'live'] }: {
  repo: RepoGit;
  disabled?: boolean;
  onChat: (branch: string) => void;
  onShow: (view: 'graph' | 'live', branch: string | null) => void;
  order?: GitView[];
}) {
  return (
    <div className="rounded-lg border border-brand-border divide-y divide-brand-border">
      {order.map((v) => (
        <ViewPicker
          key={v}
          row
          repo={repo}
          view={v}
          disabled={disabled}
          onPick={(b) => (v === 'chat' ? b && onChat(b) : onShow(v, b))}
        />
      ))}
    </div>
  );
}

/** One view's branch: a dot that is green when it shows the commit it
 *  should, and a select. Graph and Live start with "follows chat". */
export function ViewPicker({ repo, view, disabled, onPick, onCreate, label = true, row = false, compact = false }: {
  repo: RepoGit;
  view: GitView;
  disabled?: boolean;
  /** A branch, or ``null`` to follow the chat again. */
  onPick: (branch: string | null) => void;
  /** Lets the list create a branch (the chat's column only). */
  onCreate?: (branch: string) => void;
  /** Show the view's name; off where the place already says it (Live tab). */
  label?: boolean;
  /** A line of a list (see ``ViewList``) instead of a box of its own. */
  row?: boolean;
  /** Compact secondary pill showing "follows chat" when unpinned. */
  compact?: boolean;
}) {
  const pin = view === 'graph' ? repo.graph_pin : view === 'live' ? repo.live_pin : null;
  const { tone, note } = viewStatus(repo, view);
  return (
    <span
      title={note}
      className={
        row
          ? 'flex items-center gap-3 h-9 px-3'
          : compact
            ? 'inline-flex items-center gap-1.5 h-7 pl-2.5 pr-1 rounded-lg border border-brand-border/70 bg-white/[0.02] hover:border-brand-border transition-colors'
            : `inline-flex items-center gap-1.5 h-8 pl-2.5 rounded-lg border border-brand-border/80 bg-brand-ink/90 hover:border-brand-border transition-colors ${!label ? 'w-full max-w-[220px]' : ''}`
      }
    >
      {row && <span className="w-12 text-[12.5px] text-brand-mute">{VIEW_LABEL[view]}</span>}
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: tone }} />
      {label && !row && (
        <span className={compact ? 'text-[11px] text-brand-mute' : 'text-[11.5px] uppercase tracking-[0.1em] text-brand-mute'}>
          {VIEW_LABEL[view]}
        </span>
      )}
      <BranchMenu
        repo={repo}
        value={view === 'chat' ? repo.current : pin ?? ''}
        followValue={view === 'chat' ? null : ''}
        followLabel={compact ? 'follows chat' : undefined}
        disabled={disabled}
        grow={row || (!label && !compact)}
        onPick={(v) => onPick(v || null)}
        onCreate={onCreate}
      />
    </span>
  );
}

/** A branch picker styled like the app: name, "default", last commit age.
 *  The list is placed against the window so a scrolling panel cannot clip it. */
function BranchMenu({ repo, value, followValue, followLabel, disabled, grow, onPick, onCreate }: {
  repo: RepoGit;
  value: string;
  followValue: string | null;
  followLabel?: string;
  disabled?: boolean;
  grow?: boolean;
  onPick: (value: string) => void;
  onCreate?: (name: string) => void;
}) {
  const followingChat = followValue !== null && value === followValue;
  const shown = followingChat ? (followLabel ?? repo.current) : value;
  const items = useMemo<BranchItem[]>(() => repo.branches.map((b) => ({
    value: followValue !== null && b.name === repo.current ? followValue : b.name,
    name: b.name,
    note: b.name === repo.default ? 'default' : b.current ? 'chat' : undefined,
    at: b.commits[0]?.at ?? null,
  })), [repo.branches, repo.current, repo.default, followValue]);
  return (
    <BranchSearch
      items={items}
      value={value}
      disabled={disabled}
      onPick={onPick}
      onCreate={onCreate}
      createFrom={repo.default}
      className={`h-full ${grow ? 'flex-1' : 'max-w-[200px]'} min-w-0 pr-2 ${
        followingChat && followLabel
          ? 'font-sans text-[11.5px] text-brand-mute'
          : 'font-mono text-[12px] text-brand-text'
      }`}
    >
      <span className="truncate">{shown || 'detached'}</span>
    </BranchSearch>
  );
}

type BranchItem = { value: string; name: string; note?: string; at?: number | null };

const BRANCH_ROWS = 40;
const POPOVER_H = 360;

/** What git accepts as a branch name, roughly (``git check-ref-format``). */
function branchNameError(name: string): string | null {
  if (!/^[A-Za-z0-9._/-]+$/.test(name)) return 'Letters, digits, - _ . / only';
  if (name.startsWith('-') || name.startsWith('/') || name.endsWith('/') || name.endsWith('.')
      || name.endsWith('.lock') || name.includes('..') || name.includes('//')) return 'Not a valid branch name';
  return null;
}

/**
 * Searchable dropdown menu of branches: chosen first, then default, then most recent.
 */
function BranchSearch({ items, value, disabled, className, children, onPick, onCreate, createFrom }: {
  items: BranchItem[];
  value: string;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
  onPick: (value: string) => void;
  onCreate?: (name: string) => void;
  createFrom?: string;
}) {
  const [at, setAt] = useState<{ top: number; left: number; width: number } | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const open = at !== null;

  useEffect(() => {
    if (!open) return;
    const close = () => { setAt(null); setQuery(''); };
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !button.current?.contains(t)) close();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const moved = (e: Event) => { if (!pop.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', moved, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const q = query.trim();
  const sorted = useMemo(() => [...items].sort((a, b) =>
    Number(b.value === value) - Number(a.value === value)
    || Number(b.note === 'default') - Number(a.note === 'default')
    || (b.at ?? 0) - (a.at ?? 0)
    || a.name.localeCompare(b.name)), [items, value]);
  const matches = q ? sorted.filter((it) => it.name.toLowerCase().includes(q.toLowerCase())) : sorted;
  const rows = matches.slice(0, BRANCH_ROWS);
  const exact = items.some((it) => it.name === q);
  const invalid = q ? branchNameError(q) : null;
  const canCreate = !!onCreate && !!q && !exact && !invalid;
  const first = canCreate ? -1 : 0;

  useEffect(() => { setActive(first); }, [q, first]);
  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const close = () => { setAt(null); setQuery(''); };
  const choose = (it: BranchItem) => { close(); if (it.value !== value) onPick(it.value); };
  const create = () => { if (!canCreate) return; close(); onCreate!(q); };

  const toggle = () => {
    if (open || !button.current) { close(); return; }
    const r = button.current.getBoundingClientRect();
    const width = Math.max(r.width, 280);
    const below = window.innerHeight - r.bottom - 8;
    const top = below >= POPOVER_H || below >= r.top ? r.bottom + 4 : Math.max(8, r.top - 4 - POPOVER_H);
    const left = Math.min(r.left, window.innerWidth - width - 8);
    setAt({ top, left: Math.max(8, left), width });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, first)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (active === -1) create();
      else if (rows[active]) choose(rows[active]!);
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        onClick={toggle}
        className={`inline-flex items-center gap-1.5 disabled:opacity-50 ${className ?? ''}`}
      >
        {children}
        <ChevronDown size={12} className={`ml-auto flex-shrink-0 text-brand-mute transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {at && createPortal(
        <div
          ref={pop}
          style={{ position: 'fixed', top: at.top, left: at.left, width: at.width, maxHeight: POPOVER_H }}
          className="z-50 flex flex-col rounded-xl border border-brand-border bg-brand-panel-raised shadow-elev-2 animate-fade-up"
        >
          <div className="p-2 border-b border-brand-border/70">
            <div className="relative">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-brand-mute pointer-events-none" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKey}
                placeholder={onCreate ? 'Find or create a branch…' : 'Find a branch…'}
                className="w-full h-8 pl-7 pr-2 rounded-lg bg-brand-ink border border-brand-border font-mono text-[12px] text-brand-text focus:outline-none focus:border-brand-accent"
              />
            </div>
          </div>
          <div ref={list} className="flex-1 min-h-0 overflow-y-auto p-1">
            {canCreate && (
              <button
                type="button"
                data-active={active === -1}
                onMouseEnter={() => setActive(-1)}
                onClick={create}
                className={`w-full h-8 px-2.5 rounded-md flex items-center gap-2 text-left text-[12px] ${
                  active === -1 ? 'bg-brand-accent/15 text-brand-text' : 'text-brand-text'
                }`}
              >
                <Plus size={12} className="flex-shrink-0 text-brand-accent" />
                <span className="min-w-0 truncate">Create <span className="font-mono">{q}</span></span>
                {createFrom && <span className="ml-auto text-[10.5px] text-brand-mute flex-shrink-0">from {createFrom}</span>}
              </button>
            )}
            {q && invalid && onCreate && !exact && (
              <p className="px-3 py-1.5 text-[11.5px] text-amber-300">{invalid}</p>
            )}
            {rows.map((it, i) => {
              const on = it.value === value;
              return (
                <button
                  key={it.name}
                  type="button"
                  data-active={active === i}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(it)}
                  className={`w-full h-8 px-2.5 rounded-md flex items-center gap-2 text-left text-[12px] ${
                    active === i ? 'bg-white/[0.06] text-brand-text' : on ? 'text-brand-text' : 'text-brand-mute'
                  }`}
                >
                  <Check size={12} className={`flex-shrink-0 ${on ? 'text-emerald-400' : 'invisible'}`} />
                  <span className="min-w-0 font-mono truncate">{it.name}</span>
                  {it.note && <span className="text-[10.5px] text-brand-mute flex-shrink-0">{it.note}</span>}
                  <span className="ml-auto text-[10.5px] text-brand-mute/80 flex-shrink-0">{it.at ? ago(it.at) : ''}</span>
                </button>
              );
            })}
            {matches.length === 0 && !canCreate && (
              <p className="px-3 py-2 text-[12px] text-brand-mute">No matching branch.</p>
            )}
          </div>
          {matches.length > rows.length && (
            <p className="px-3 py-1.5 border-t border-brand-border/70 text-[11px] text-brand-mute">
              {matches.length - rows.length} more — keep typing to narrow
            </p>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

/** Green: the view shows the commit it should. Amber: older. Grey: off. */
function viewStatus(repo: RepoGit, view: GitView): { tone: string; note: string } {
  const green = '#34d399', amber = '#fbbf24', grey = '#6b7280';
  if (view === 'chat') {
    return repo.dirty
      ? { tone: amber, note: `Chat is on ${repo.current}, with uncommitted edits.` }
      : { tone: green, note: `Chat is on ${repo.current} @ ${shortSha(repo.sha)}.` };
  }
  const side = view === 'graph' ? repo.graph : repo.preview;
  const want = branchOf(repo, view);
  const pinned = view === 'graph' ? repo.graph_pin : repo.live_pin;
  const what = view === 'graph' ? 'Graph' : 'Live';
  if (!side) {
    return view === 'live'
      ? { tone: grey, note: 'Live is not running; it will start on this branch.' }
      : { tone: grey, note: 'Not scanned yet.' };
  }
  if (side.source === 'import') return { tone: amber, note: `${what} shows the initial import of ${side.branch}.` };
  const fresh = side.branch === want && (pinned ? true : side.sha === repo.sha);
  return fresh
    ? { tone: green, note: `${what} shows ${want} @ ${shortSha(side.sha)}.` }
    : { tone: amber, note: `${what} shows ${side.branch} @ ${shortSha(side.sha)}; ${want} has moved.` };
}

function Chip({ tone, children }: { tone: 'violet' | 'amber' | 'sky'; children: React.ReactNode }) {
  const c = tone === 'violet' ? '#a78bfa' : tone === 'sky' ? '#60a5fa' : '#fbbf24';
  return (
    <span
      className="inline-flex items-center h-5 px-2 rounded-full border text-[10.5px] font-medium shrink-0 tabular-nums"
      style={{ color: c, borderColor: `${c}44`, background: `${c}14` }}
    >
      {children}
    </span>
  );
}

// ─── Smooth, responsive branch list (replaces dense 1000px SVG) ────────────

const VIEW_PILL: Record<GitView, { label: string; cls: string }> = {
  chat:  { label: 'chat',  cls: 'text-emerald-300 bg-emerald-400/12 border-emerald-400/30' },
  graph: { label: 'graph', cls: 'text-sky-300 bg-sky-400/12 border-sky-400/30' },
  live:  { label: 'live',  cls: 'text-pink-300 bg-pink-400/12 border-pink-400/30' },
};

/**
 * Clean, retina-crisp branch list used inside both the Git tab and the
 * Architecture Map's side panel. Shows each branch's status, active views,
 * latest commit, relative time, and expandable recent history — with smooth
 * 1-click switching and zero cramped SVG text.
 */
export const BranchLanes = memo(function BranchLanes({
  repo,
  disabled,
  onApply,
  limit = 6,
  defaultViews,
}: {
  repo: RepoGit;
  disabled?: boolean;
  onApply: (branch: string, views: GitView[]) => void;
  limit?: number;
  defaultViews?: GitView[];
}) {
  const [showAll, setShowAll] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [views, setViews] = useState<GitView[]>(defaultViews ?? chatViews(repo));
  const [openCommits, setOpenCommits] = useState<string | null>(null);

  // Sort: current branch first, then default, then most recently updated.
  const ordered = useMemo(() => {
    return [...repo.branches].sort((a, b) =>
      Number(b.current) - Number(a.current)
      || Number(b.name === repo.default) - Number(a.name === repo.default)
      || (b.commits[0]?.at ?? 0) - (a.commits[0]?.at ?? 0)
      || a.name.localeCompare(b.name),
    );
  }, [repo.branches, repo.default]);

  const shown = showAll ? ordered : ordered.slice(0, limit);

  // Map tip SHA -> branch names so identical branches show a quiet "same as …" hint.
  const sameTipAs = useMemo(() => {
    const bySha = new Map<string, string[]>();
    for (const b of ordered) {
      const sha = b.commits[0]?.sha;
      if (sha) bySha.set(sha, [...(bySha.get(sha) ?? []), b.name]);
    }
    const hint = new Map<string, string>();
    for (const names of bySha.values()) {
      if (names.length < 2) continue;
      const primary = names.includes(repo.default) ? repo.default : names[0]!;
      for (const n of names) {
        if (n !== primary) hint.set(n, primary);
      }
    }
    return hint;
  }, [ordered, repo.default]);

  const activeViewsFor = (branchName: string): GitView[] =>
    (['chat', 'graph', 'live'] as const).filter((v) => branchOf(repo, v) === branchName);

  if (ordered.length === 0) {
    return <p className="text-[12.5px] text-brand-mute">No branches found.</p>;
  }

  return (
    <div className="space-y-1.5">
      {shown.map((b: Branch) => {
        const latest = b.commits[0];
        const isDefault = b.name === repo.default;
        const isEvariste = b.name.startsWith('evariste/');
        const onViews = activeViewsFor(b.name);
        const isPicked = pending === b.name;
        const isHistoryOpen = openCommits === b.name;
        const sameAs = sameTipAs.get(b.name);
        const dotColor = b.current
          ? '#34d399'
          : isEvariste
            ? '#a78bfa'
            : isDefault
              ? '#e5e7eb'
              : '#6b7280';

        return (
          <div
            key={b.name}
            className={`rounded-xl border transition-colors ${
              isPicked
                ? 'border-brand-accent/60 bg-brand-accent/[0.08]'
                : b.current
                  ? 'border-emerald-400/25 bg-emerald-400/[0.04]'
                  : 'border-brand-border/60 bg-brand-panel/50 hover:border-brand-border hover:bg-white/[0.025]'
            }`}
          >
            <div className="px-3 py-2.5 flex items-start gap-2.5">
              {/* Clickable main area selects branch to switch */}
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setPending(isPicked ? null : b.name);
                  setViews(defaultViews ?? chatViews(repo));
                }}
                className="flex-1 min-w-0 text-left disabled:cursor-default"
              >
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: dotColor }}
                  />
                  <span
                    className={`font-mono text-[12.5px] truncate max-w-full ${
                      b.current ? 'font-semibold text-brand-text' : 'text-brand-text/90'
                    }`}
                    title={b.name}
                  >
                    {b.name}
                  </span>

                  {isDefault && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] border border-brand-border/70 bg-white/[0.03] text-brand-mute">
                      default
                    </span>
                  )}

                  {onViews.map((v) => (
                    <span
                      key={v}
                      className={`px-1.5 py-0.5 rounded-md text-[10px] border font-medium ${VIEW_PILL[v].cls}`}
                    >
                      {VIEW_PILL[v].label}
                    </span>
                  ))}

                  {sameAs && (
                    <span className="text-[10.5px] text-brand-mute/75 truncate">
                      = {sameAs}
                    </span>
                  )}
                </div>

                {latest && (
                  <div className="mt-1 pl-3.5 flex items-center gap-2 text-[11.5px] text-brand-mute min-w-0">
                    <code className="font-mono text-[10.5px] text-brand-mute/80 shrink-0">
                      {shortSha(latest.sha)}
                    </code>
                    <span className="truncate flex-1 min-w-0">{latest.subject}</span>
                    <span className="shrink-0 text-[11px] text-brand-mute/75">{ago(latest.at)}</span>
                  </div>
                )}
              </button>

              {/* Right-side compact sync indicators + commit history toggle */}
              <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                {b.ahead > 0 && (
                  <span className="text-[10.5px] font-mono text-brand-violet tabular-nums" title={`${b.ahead} commits ahead of origin`}>
                    {b.ahead}↑
                  </span>
                )}
                {b.behind > 0 && (
                  <span className="text-[10.5px] font-mono text-sky-400 tabular-nums" title={`${b.behind} commits behind origin`}>
                    {b.behind}↓
                  </span>
                )}
                {b.commits.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setOpenCommits(isHistoryOpen ? null : b.name)}
                    title={isHistoryOpen ? 'Hide recent commits' : `Show ${b.commits.length} recent commits`}
                    className={`p-1 rounded-md transition-colors ${
                      isHistoryOpen
                        ? 'text-brand-text bg-white/[0.08]'
                        : 'text-brand-mute hover:text-brand-text hover:bg-white/[0.05]'
                    }`}
                  >
                    <GitCommitHorizontal size={13} />
                  </button>
                )}
              </div>
            </div>

            {/* Inline recent commits drawer (only when toggled on) */}
            {isHistoryOpen && b.commits.length > 0 && (
              <div className="px-3 pb-2.5 pt-1 border-t border-brand-border/50 space-y-1">
                {b.commits.slice(0, 6).map((c) => (
                  <div key={c.sha} className="flex items-center gap-2 text-[11px] text-brand-mute min-w-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        c.evariste ? 'bg-brand-violet' : 'bg-brand-mute/50'
                      }`}
                    />
                    <code className="font-mono text-[10.5px] text-brand-mute/80 shrink-0">{shortSha(c.sha)}</code>
                    <span className="truncate flex-1 text-brand-text/85">{c.subject}</span>
                    <span className="shrink-0 text-brand-mute/70">{ago(c.at)}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Smooth inline switch confirmation directly inside the picked branch */}
            {isPicked && (
              <div className="px-3 py-2.5 border-t border-brand-accent/25 bg-brand-ink/40 flex flex-wrap items-center gap-2 rounded-b-xl animate-fade-up">
                <span className="text-[11.5px] text-brand-mute">Use for</span>
                <ViewToggles value={views} onChange={setViews} />
                <div className="ml-auto flex items-center gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={disabled || views.length === 0}
                    onClick={() => { onApply(b.name, views); setPending(null); }}
                  >
                    Switch
                  </Button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {ordered.length > limit && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="px-2 py-1 text-[11.5px] text-brand-mute hover:text-brand-text transition-colors"
        >
          {showAll ? 'Show fewer branches' : `Show all ${ordered.length} branches`}
        </button>
      )}
    </div>
  );
});
