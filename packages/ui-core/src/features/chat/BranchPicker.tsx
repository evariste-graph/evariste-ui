/**
 * Which branch a chat works on.
 *
 * The chip says it in words: a new branch in every repo (the default),
 * the current branches (Ask and Plan, which never edit), or the
 * branches picked per repo. A click opens a modal that fetches each
 * repo's branches from its remote, so branches pushed elsewhere show.
 * The branch can change mid-conversation; the modal asks whether Live and
 * the graph move with it (yes unless unticked).
 *
 * ``BranchChoice`` is a discriminated union: ``kind`` tells TypeScript
 * which shape it holds, so ``choice.branches`` only type-checks after
 * ``choice.kind === 'pick'``.
 */
import { Check, GitBranch, GitBranchPlus, Loader2, RefreshCw, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Link } from 'react-router-dom';

import type { RepoBranchList, WorkspaceRepoState } from '../../api/types';
import { useCoreHost } from '../../ports';
import { Modal } from '../../ui/Modal';
import { useGit } from '../project/useGit';

export type BranchChoice =
  | { kind: 'new'; name?: string }
  | { kind: 'pick'; branches: Record<string, string> };

const short = (repo: string) => repo.split('/').pop() ?? repo;

/**
 * What can follow ``evariste/`` in a branch the server accepts:
 * letters, digits, ``.``, ``_`` and ``-``. Anything else becomes a
 * dash, and runs of dots collapse because git refuses ``..``.
 */
export function branchSlug(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[-.]+/, '').slice(0, 80);
}

/** One line for the chip: what the next turn will work on. */
function describe(choice: BranchChoice, edits: boolean, repoCount: number): string {
  if (choice.kind === 'pick') {
    const names = [...new Set(Object.values(choice.branches))];
    return names.length === 1 ? names[0]! : `${names.length} branches`;
  }
  if (!edits) return 'current branches';
  if (choice.name) return `evariste/${choice.name}`;
  return repoCount > 1 ? `new branch · ${repoCount} repos` : 'new branch';
}

export function BranchChip({ projectId, repos, choice, onChoice, branch, edits, locked, started }: {
  projectId: string;
  repos: WorkspaceRepoState[];
  choice: BranchChoice;
  /** ``views``: Live and the graph move to the new branch too. */
  onChoice: (choice: BranchChoice, views: boolean) => void;
  /** The conversation's branch once the first reply named it. */
  branch: string | null;
  /** The picked mode edits files (Agent, Debug). */
  edits: boolean;
  /** A turn is running: the branch cannot change under it. */
  locked: boolean;
  /** The conversation has turns, so a change moves it to another branch. */
  started: boolean;
}) {
  const [open, setOpen] = useState(false);
  const label = choice.kind === 'new' && branch ? branch : describe(choice, edits, repos.length);
  const detail = repos
    .map((r) => `${short(r.name)}: ${r.branch || 'detached'}${r.dirty ? ' (uncommitted changes)' : ''}`)
    .join('\n');
  const uncommitted = repos.some((r) => r.dirty);
  const Icon = choice.kind === 'new' && edits && !branch ? GitBranchPlus : GitBranch;
  return (
    <>
      <button
        type="button"
        disabled={locked}
        onClick={() => setOpen(true)}
        title={`${locked ? 'Wait for the reply to change the branch.' : 'Change the branch'}\n\n${detail}`}
        className="inline-flex items-center gap-1 min-w-0 max-w-[45%] h-6 px-2 rounded-full text-[11px] text-brand-mute bg-white/[0.05] enabled:hover:bg-white/[0.09] disabled:cursor-default"
      >
        <Icon size={11} className="text-brand-violet flex-shrink-0" />
        <code className="font-mono truncate text-brand-text">{label}</code>
        {uncommitted && <span className="text-brand-warning flex-shrink-0">·</span>}
      </button>
      {open && (
        <BranchModal
          projectId={projectId}
          choice={choice}
          edits={edits}
          started={started}
          onClose={() => setOpen(false)}
          onChoice={(c, views) => { onChoice(c, views); setOpen(false); }}
        />
      )}
    </>
  );
}

function BranchModal({ projectId, choice, edits, started, onClose, onChoice }: {
  projectId: string;
  choice: BranchChoice;
  edits: boolean;
  started: boolean;
  onClose: () => void;
  onChoice: (choice: BranchChoice, views: boolean) => void;
}) {
  const { routes } = useCoreHost();
  const [views, setViews] = useState(true);
  // The project's branches, shared with the Git tab: already loaded there,
  // so the list shows at once. Fetch asks each remote again.
  const git = useGit(projectId);
  const [kind, setKind] = useState<BranchChoice['kind']>(choice.kind);
  const [picked, setPicked] = useState<Record<string, string>>(
    choice.kind === 'pick' ? choice.branches : {},
  );
  const [name, setName] = useState(choice.kind === 'new' ? choice.name ?? '' : '');
  const lists = useMemo<RepoBranchList[] | null>(() => git.state?.repos.map((r) => ({
    repo: r.repo, current: r.current, default: r.default,
    local: r.branches.filter((b) => b.local).map((b) => b.name),
    remote: r.branches.filter((b) => b.remote).map((b) => b.name),
  })) ?? null, [git.state]);
  const failed = lists ? null : git.error;
  const fetching = git.busy === 'fetch' || (!lists && !failed);
  useEffect(() => {
    if (!lists) return;
    // ``{...current, ...prev}``: a repo keeps what was picked; the rest start on their current branch.
    setPicked((prev) => ({ ...Object.fromEntries(lists.map((r) => [r.repo, r.current])), ...prev }));
  }, [lists]);
  // Branches every repo has, so one pick moves them all.
  const shared = useMemo(() => {
    if (!lists || lists.length < 2) return [];
    const sets = lists.map((r) => new Set([...r.local, ...r.remote]));
    return [...sets[0]!].filter((b) => sets.every((s) => s.has(b))).sort();
  }, [lists]);
  const allOn = lists && new Set(lists.map((r) => picked[r.repo] ?? r.current)).size === 1
    ? picked[lists[0]!.repo] ?? lists[0]!.current : '';

  // A name may not end in a dash or a dot; an empty one lets the server name it.
  const finalName = name.replace(/[-.]+$/, '');
  const apply = () => onChoice(kind === 'new'
    ? (finalName ? { kind: 'new', name: finalName } : { kind: 'new' })
    : { kind: 'pick', branches: picked }, views);

  return (
    <Modal
      title="Branch for this chat"
      subtitle={started
        ? 'The next turns commit there; earlier turns stay on the branch they used.'
        : 'Évariste commits each turn there; you review, revert and push.'}
      onClose={onClose}
      width={460}
      footer={
        <>
          <label className="mr-auto inline-flex items-center gap-1.5 text-[11.5px] text-brand-mute"
                 title="Point Live preview and the graph at this branch too">
            <input type="checkbox" checked={views} onChange={(e) => setViews(e.target.checked)} />
            Live and graph follow
          </label>
          <button type="button" onClick={onClose}
            className="h-7 px-3 rounded-full text-[12px] text-brand-mute hover:text-brand-text">
            Cancel
          </button>
          <button type="button" onClick={apply} disabled={kind === 'pick' && !lists}
            className="h-7 px-3.5 rounded-full text-[12px] bg-brand-accent text-white hover:bg-brand-violet hover:text-brand-ink disabled:opacity-40">
            {kind === 'new' ? 'Use a new branch' : 'Use these branches'}
          </button>
        </>
      }
    >
      <div className="space-y-2">
        <Option active={kind === 'new'} onClick={() => setKind('new')}
          icon={<GitBranchPlus size={14} />} title="New branch in every repo"
          hint={edits
            ? 'evariste/… named from your request, cut from each repo’s default branch.'
            : 'Ask and Plan never edit, so they read each repo’s current branch.'} />
        {kind === 'new' && edits && (
          <label className="flex items-center h-8 rounded-lg border border-brand-border bg-black/20 px-3 focus-within:border-brand-accent/60">
            <span className="font-mono text-[12px] text-brand-mute">evariste/</span>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(branchSlug(e.target.value))}
              onKeyDown={(e) => { if (e.key === 'Enter') apply(); }}
              placeholder="named from your request"
              aria-label="New branch name"
              className="flex-1 min-w-0 bg-transparent font-mono text-[12px] text-brand-text placeholder:text-brand-mute/60 focus:outline-none"
            />
          </label>
        )}
        <Option active={kind === 'pick'} onClick={() => setKind('pick')}
          icon={<GitBranch size={14} />} title="Existing branches"
          hint="Pick a branch per repo, local or on the remote." />
        {kind === 'pick' && (
          <div className="mt-1 rounded-lg border border-brand-border divide-y divide-brand-border">
            <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] text-brand-mute">
              <span className="flex-1">
                {lists ? `${lists.length} ${lists.length === 1 ? 'repo' : 'repos'}` : 'Reading branches…'}
              </span>
              <button type="button" onClick={() => void git.load(true)} disabled={fetching}
                className="inline-flex items-center gap-1 hover:text-brand-text disabled:opacity-40">
                <RefreshCw size={10} className={fetching ? 'animate-spin' : ''} /> Fetch
              </button>
            </div>
            {failed && <p className="px-3 py-2 text-[11px] text-brand-danger">{failed}</p>}
            {!lists && !failed && (
              <div className="flex justify-center py-4 text-brand-mute"><Loader2 size={14} className="animate-spin" /></div>
            )}
            {shared.length > 0 && (
              <label className="flex items-center gap-2 px-3 py-2">
                <span className="text-[12px] text-brand-text flex-shrink-0">All repos</span>
                <span className="flex-1" />
                <select
                  value={allOn && shared.includes(allOn) ? allOn : ''}
                  onChange={(e) => {
                    const b = e.target.value;
                    if (b && lists) setPicked(Object.fromEntries(lists.map((r) => [r.repo, b])));
                  }}
                  className="max-w-[260px] h-6 rounded-md border border-brand-border bg-black/30 px-1.5 font-mono text-[11px] text-brand-violet focus:outline-none"
                >
                  <option value="">{allOn ? 'pick one for all' : 'mixed · pick one for all'}</option>
                  {shared.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </label>
            )}
            {lists?.map((r) => (
              <RepoBranches key={r.repo} list={r} value={picked[r.repo] ?? r.current}
                onPick={(b) => setPicked((prev) => ({ ...prev, [r.repo]: b }))} />
            ))}
          </div>
        )}
        <Link to={`${routes.projectPath(projectId)}?tab=git`} onClick={onClose}
          className="block pt-1 text-[11px] text-brand-mute hover:text-brand-text">
          Manage every branch in the <span className="text-brand-violet">Git tab</span>
        </Link>
      </div>
    </Modal>
  );
}

function Option({ active, onClick, icon, title, hint }: {
  active: boolean; onClick: () => void; icon: React.ReactNode; title: string; hint: string;
}) {
  return (
    <button type="button" onClick={onClick}
      className={[
        'w-full flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
        active ? 'border-brand-accent/60 bg-brand-accent/10' : 'border-brand-border hover:bg-white/[0.03]',
      ].join(' ')}>
      <span className={active ? 'text-brand-violet mt-0.5' : 'text-brand-mute mt-0.5'}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-[12px] text-brand-text">{title}</span>
        <span className="block text-[11px] text-brand-mute">{hint}</span>
      </span>
      <span className={[
        'mt-0.5 w-3.5 h-3.5 rounded-full border flex items-center justify-center',
        active ? 'border-brand-violet bg-brand-violet' : 'border-brand-border',
      ].join(' ')}>
        {active && <Check size={9} className="text-brand-ink" strokeWidth={3} />}
      </span>
    </button>
  );
}

/** One repo: its picked branch, and on click a filterable list. */
function RepoBranches({ list, value, onPick }: {
  list: RepoBranchList; value: string; onPick: (branch: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  // Local branches, then the remote's that are not checked out here yet.
  const names = useMemo(() => {
    const local = new Set(list.local);
    return [...list.local, ...list.remote.filter((b) => !local.has(b))]
      .filter((b) => b.toLowerCase().includes(q.trim().toLowerCase()));
  }, [list, q]);
  const tag = (b: string) =>
    [b === list.current && 'current', b === list.default && 'default', !list.local.includes(b) && 'remote']
      .filter(Boolean).join(' · ');

  return (
    <div className="px-3 py-2">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-2 text-left">
        <span className="text-[12px] text-brand-text flex-shrink-0">{short(list.repo)}</span>
        <span className="flex-1" />
        <code className="font-mono text-[11px] text-brand-violet truncate">{value}</code>
        {tag(value) && <span className="text-[10px] text-brand-mute flex-shrink-0">{tag(value)}</span>}
      </button>
      {open && (
        <div className="mt-2 rounded-md border border-brand-border bg-black/20">
          <label className="flex items-center gap-1.5 px-2 border-b border-brand-border">
            <Search size={11} className="text-brand-mute" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter branches"
              className="flex-1 h-7 bg-transparent text-[11px] text-brand-text placeholder:text-brand-mute focus:outline-none" />
          </label>
          <ul className="max-h-40 overflow-y-auto py-1">
            {names.length === 0 && <li className="px-2.5 py-1 text-[11px] text-brand-mute italic">No branch matches</li>}
            {names.map((b) => (
              <li key={b}>
                <button type="button" onClick={() => { onPick(b); setOpen(false); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1 text-left hover:bg-brand-accent/15">
                  <code className="font-mono text-[11px] text-brand-text truncate flex-1">{b}</code>
                  <span className="text-[10px] text-brand-mute">{tag(b)}</span>
                  {b === value && <Check size={11} className="text-brand-violet" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
