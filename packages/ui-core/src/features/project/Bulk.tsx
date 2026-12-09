/**
 * Picking several repos at once, for Live and the Git tab.
 *
 * ``useSelection(keys)`` holds the ticked repo names; a name that left
 * the list (a repo detached) drops out on its own. ``BulkBar`` is the
 * strip that appears once something is ticked, with the actions for the
 * picked repos.
 */
import { useCallback, useMemo, useState } from 'react';
import { X } from 'lucide-react';

import type { RepoGit } from '../../api/types';

export function useSelection(keys: string[]) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  // Only names still in the list count, so a detached repo is never acted on.
  const selected = useMemo(() => keys.filter((k) => picked.has(k)), [keys, picked]);
  const toggle = useCallback((key: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  }), []);
  const all = keys.length > 0 && selected.length === keys.length;
  const toggleAll = useCallback(() => setPicked(all ? new Set() : new Set(keys)), [all, keys]);
  const clear = useCallback(() => setPicked(new Set()), []);
  return { selected, has: (key: string) => picked.has(key), toggle, toggleAll, clear, all };
}

/** A checkbox; ``mixed`` draws the "some ticked" dash. */
export function SelectBox({ checked, mixed = false, onChange, label }: {
  checked: boolean;
  mixed?: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      title={label}
      checked={checked}
      // ``indeterminate`` is a DOM property, not an attribute: set it on the element.
      ref={(el) => { if (el) el.indeterminate = mixed; }}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      className="w-3.5 h-3.5 accent-[#8b7cff] cursor-pointer flex-shrink-0"
    />
  );
}

export function BulkBar({ count, onClear, children }: {
  count: number;
  onClear: () => void;
  children: React.ReactNode;
}) {
  if (count === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-brand-accent/40 bg-brand-accent/10 px-3 py-2 text-[12.5px] animate-fade-up">
      <span className="text-brand-text">{count} {count === 1 ? 'repo' : 'repos'} selected</span>
      <span className="w-px h-4 bg-brand-border mx-1" />
      {children}
      <span className="ml-auto" />
      <button type="button" onClick={onClear} title="Clear the selection"
              className="text-brand-mute hover:text-brand-text"><X size={13} /></button>
    </div>
  );
}

/** Branches every one of ``repos`` has, so one pick fits them all. */
export function sharedBranches(repos: RepoGit[]): string[] {
  if (repos.length === 0) return [];
  const sets = repos.map((r) => new Set(r.branches.map((b) => b.name)));
  return [...sets[0]!].filter((b) => sets.every((s) => s.has(b))).sort();
}

/** A compact select over ``branches``; picking one calls ``onPick`` and resets. */
export function BranchSelect({ branches, placeholder, disabled, onPick, current, hint }: {
  branches: string[];
  placeholder: string;
  disabled?: boolean;
  onPick: (branch: string) => void;
  /** The branch the selected repos are on now; `null` when they differ. */
  current?: string | null;
  /** Hover text when disabled for a reason other than no shared branch. */
  hint?: string;
}) {
  const label = current ?? (current === null ? 'mixed branches' : branches.length === 0 ? 'no shared branch' : placeholder);
  return (
    <select
      value=""
      disabled={disabled || branches.length === 0}
      onChange={(e) => { if (e.target.value) onPick(e.target.value); }}
      title={hint ?? (branches.length === 0 ? 'The selected repos share no branch' : placeholder)}
      className="h-7 max-w-[260px] rounded-md border border-brand-border bg-brand-ink px-2 font-mono text-[12px] text-brand-text disabled:opacity-60"
    >
      <option value="">{label}</option>
      {branches.filter((b) => b !== current).map((b) => <option key={b} value={b}>{b}</option>)}
    </select>
  );
}
