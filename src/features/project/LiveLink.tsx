/**
 * Developers whose editor mirrors into this project, and how to join.
 *
 * ``evariste link`` in a checkout makes the local MCP server merge
 * each scan into the project and light the map while the agent reads.
 * The chip lists who is connected right now; with nobody connected
 * it offers the three commands to run.
 */
import { useState } from 'react';
import { Check, Copy, Radio, Terminal } from 'lucide-react';

import { useProjectActivity, type LiveSession } from './useProjectActivity';

/** Quote names with spaces so the shell passes one argument. */
const linkCommand = (projectName: string) =>
  `evariste link ${/\s/.test(projectName) ? JSON.stringify(projectName) : projectName}`;

export function CopyLine({ text, label = 'Copy', prefix }: { text: string; label?: string; prefix?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  };
  return (
    <div className="flex items-center gap-2 rounded-lg bg-brand-ink border border-brand-border px-2.5 py-1.5 font-mono text-[11.5px] text-brand-text">
      {prefix && <span className="text-brand-mute select-none">{prefix}</span>}
      <code className="flex-1 truncate" title={text}>{text}</code>
      <button type="button" onClick={copy} title={label} aria-label={label}
              className="text-brand-mute hover:text-brand-text">
        {copied ? <Check size={12} className="text-brand-success" /> : <Copy size={12} />}
      </button>
    </div>
  );
}

/** The three commands a developer runs once, in the repo folder. */
export function LinkSnippet({ projectName }: { projectName: string }) {
  return (
    <div className="space-y-1.5">
      <CopyLine text="evariste login" prefix="$" />
      <CopyLine text={linkCommand(projectName)} prefix="$" />
      <p className="text-[11px] text-brand-mute">
        Then restart the Évariste MCP server in the editor. Each save updates this project&apos;s map,
        and boxes light up while the agent reads them.
      </p>
    </div>
  );
}

function ago(seconds: number): string {
  const s = Math.max(0, Math.round(Date.now() / 1000 - seconds));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

function SessionRow({ s }: { s: LiveSession }) {
  return (
    <li className="flex items-start gap-2 py-1.5">
      <span className="mt-1 w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse flex-shrink-0" />
      <div className="min-w-0">
        <p className="text-[12px] text-brand-text truncate">{s.who}</p>
        <p className="text-[10.5px] text-brand-mute truncate">
          {s.repo?.split('/').pop()}{s.branch ? ` · ${s.branch}` : ''}
          {s.last_tool ? ` · ${s.last_tool} ${ago(s.last_seen)}` : ` · joined ${ago(s.since)}`}
        </p>
      </div>
    </li>
  );
}

export function LiveChip({ projectId, projectName }: { projectId: string; projectName: string }) {
  const { sessions } = useProjectActivity(projectId);
  const [open, setOpen] = useState(false);
  const live = sessions.length > 0;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={[
          'inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-[12px] transition-colors',
          live ? 'border-emerald-400/50 bg-emerald-400/10 text-emerald-200' : 'border-brand-border text-brand-mute hover:text-brand-text',
        ].join(' ')}
      >
        {live ? <Radio size={12} /> : <Terminal size={12} />}
        {live ? `Live · ${sessions.length} ${sessions.length === 1 ? 'editor' : 'editors'}` : 'Link your editor'}
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-30 w-[340px] surface p-3 shadow-xl">
          {live && (
            <ul className="mb-2 divide-y divide-brand-border/60">
              {sessions.map((s) => <SessionRow key={`${s.who}-${s.since}`} s={s} />)}
            </ul>
          )}
          <p className="text-[11px] uppercase tracking-[0.14em] text-brand-mute mb-1.5">
            {live ? 'Add another editor' : 'Mirror an editor here'}
          </p>
          <LinkSnippet projectName={projectName} />
        </div>
      )}
    </div>
  );
}
