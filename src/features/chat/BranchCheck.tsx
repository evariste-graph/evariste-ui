/**
 * Before a chat turn: is everyone on the branch the chat works on?
 *
 * Two things are worth a pause. The repos may be on different branches
 * (a change across frontend and backend usually wants one name), and the
 * graph or Live may show another branch than the chat (the chat would
 * read and edit code you are not looking at). Either opens a small
 * confirm; "don't show this again" is remembered in the browser.
 */
import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';

import type { GitState } from '../../api/types';
import { Modal } from '../../ui/Modal';
import type { BranchChoice } from './BranchPicker';

const OFF_KEY = 'ev.chat.branchCheck.off';
const short = (repo: string) => repo.split('/').pop() ?? repo;

export const branchCheckOff = () => localStorage.getItem(OFF_KEY) === '1';

export type BranchWarning = {
  /** Repo → the branch this turn works on, when the repos differ. */
  mixed: { repo: string; branch: string }[];
  /** A view on another branch than the chat, per repo. */
  views: { repo: string; view: 'graph' | 'live'; branch: string; chat: string }[];
};

/**
 * What the next turn works on, per repo: the picked branches, the
 * conversation's branch, or each repo's current one. ``null`` for a new
 * branch, which every repo gets alike.
 */
function chatBranches(state: GitState, choice: BranchChoice, branch: string | null, edits: boolean) {
  const out: Record<string, string> = {};
  for (const r of state.repos) {
    if (choice.kind === 'pick') out[r.repo] = choice.branches[r.repo] ?? r.current;
    else if (branch?.startsWith('evariste/')) out[r.repo] = branch;
    else if (edits) return null;
    else out[r.repo] = r.current;
  }
  return out;
}

export function branchWarning(
  state: GitState | null, choice: BranchChoice, branch: string | null, edits: boolean,
): BranchWarning | null {
  if (!state || state.repos.length === 0) return null;
  const target = chatBranches(state, choice, branch, edits);
  const mixed = target && new Set(Object.values(target)).size > 1
    ? Object.entries(target).map(([repo, b]) => ({ repo, branch: b }))
    : [];
  const views: BranchWarning['views'] = [];
  for (const r of state.repos) {
    const chat = target?.[r.repo] ?? 'a new branch';
    for (const view of ['graph', 'live'] as const) {
      const pin = view === 'graph' ? r.graph_pin : r.live_pin;
      if (pin && pin !== chat) views.push({ repo: r.repo, view, branch: pin, chat });
    }
  }
  return mixed.length || views.length ? { mixed, views } : null;
}

export function BranchCheckModal({ warning, onSend, onFollow, onClose }: {
  warning: BranchWarning;
  onSend: () => void;
  /** Point the graph and Live back at the chat's branch, then send. */
  onFollow: () => void;
  onClose: () => void;
}) {
  const [off, setOff] = useState(false);
  const remember = () => { if (off) localStorage.setItem(OFF_KEY, '1'); };
  return (
    <Modal
      title="Check the branches"
      subtitle="The chat reads and commits on its branch; the graph and Live show theirs."
      onClose={onClose}
      width={520}
      footer={
        <>
          <label className="mr-auto inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-brand-mute cursor-pointer">
            <input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} />
            Don't ask again
          </label>
          <button type="button" onClick={onClose}
                  className="h-8 px-3 whitespace-nowrap rounded-full text-[12.5px] text-brand-mute hover:text-brand-text">
            Cancel
          </button>
          {warning.views.length > 0 && (
            <button type="button" onClick={() => { remember(); onFollow(); }}
                    title="Point the graph and Live at the chat's branch, then send"
                    className="h-8 px-4 whitespace-nowrap rounded-full text-[12.5px] border border-brand-border text-brand-text hover:border-brand-accent/60 hover:bg-brand-accent/10 transition-colors">
              Follow and send
            </button>
          )}
          <button type="button" onClick={() => { remember(); onSend(); }}
                  className="h-8 px-4 whitespace-nowrap rounded-full text-[12.5px] font-medium bg-brand-accent text-white hover:bg-brand-violet hover:text-brand-ink transition-colors">
            Send anyway
          </button>
        </>
      }
    >
      <div className="space-y-3 text-[12.5px]">
        {warning.mixed.length > 0 && (
          <section>
            <p className="flex items-center gap-1.5 text-brand-text">
              <AlertTriangle size={13} className="text-amber-300" /> The repos are not on the same branch
            </p>
            <ul className="mt-1 ml-5 space-y-0.5 text-brand-mute">
              {warning.mixed.map((m) => (
                <li key={m.repo}>{short(m.repo)} · <code className="text-brand-text">{m.branch}</code></li>
              ))}
            </ul>
          </section>
        )}
        {warning.views.length > 0 && (
          <section>
            <p className="flex items-center gap-1.5 text-brand-text">
              <AlertTriangle size={13} className="text-amber-300" /> Not showing what the chat works on
            </p>
            <ul className="mt-1 ml-5 space-y-0.5 text-brand-mute">
              {warning.views.map((v) => (
                <li key={`${v.repo}:${v.view}`}>
                  {short(v.repo)}: {v.view === 'live' ? 'Live' : 'the graph'} shows{' '}
                  <code className="text-brand-text">{v.branch}</code>, the chat works on{' '}
                  <code className="text-brand-text">{v.chat}</code>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}
