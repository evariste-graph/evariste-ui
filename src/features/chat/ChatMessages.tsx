/**
 * Transcript and message rendering components for ``<ChatPane />``.
 *
 * ``ChatTranscript``, ``MessageBubble``, ``ChangesBlock``, and ``FinishedTrace``
 * are wrapped in ``React.memo`` with a module-level ``REMARK_PLUGINS`` array so
 * typing in ``ComposerBox`` never re-parses Markdown or diffs.
 */
import { memo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ChevronRight,
  Hammer,
  Loader2,
  Play,
  Square,
} from 'lucide-react';

import type { ChatMode } from '../../api/types';
import { formatSavedTime, formatTokens } from '../project/formatSavings';
import { AttachmentChips } from './Attachments';
import { MODES } from './modes';
import { EvaristeChip, TraceView, chatMarkdown, evaristeUsage, type TraceItem } from './Trace';
import { permanentLiveHref, type FileChange, type UIMessage } from './turnHelpers';

// Hoisted constant so ReactMarkdown receives a stable array reference across renders.
const REMARK_PLUGINS = [remarkGfm];

const _STARTER_PROMPTS: ReadonlyArray<string> = [
  'Walk me through the architecture, from UI to database.',
  'Which frontend calls have no matching backend route?',
  'What breaks if I change the projects table?',
];

export const ChatTranscript = memo(function ChatTranscript({
  messages,
  busy,
  live,
  turnId,
  liveBase,
  stopping,
  onPickStarter,
  onBuildPlan,
  onContinueMsg,
  onStop,
}: {
  messages: UIMessage[];
  busy: boolean;
  live: TraceItem[];
  turnId?: string;
  liveBase: string | null;
  stopping: boolean;
  onPickStarter: (q: string) => void;
  onBuildPlan: () => void;
  onContinueMsg: (mode?: ChatMode) => void;
  onStop: () => void;
}) {
  return (
    <>
      {messages.length === 0 && !busy ? (
        <EmptyChat onPick={onPickStarter} />
      ) : (
        messages.map((m, i) => {
          const isLast = i === messages.length - 1;
          return (
            <MessageBubble
              key={m.turn_id ? `${m.role}-${m.turn_id}-${i}` : i}
              msg={m}
              liveBase={liveBase}
              // The latest plan can be built in one click: an Agent turn on the same branch.
              canBuild={m.mode === 'plan' && isLast && !busy}
              canContinue={m.role === 'assistant' && Boolean(m.interrupted) && isLast && !busy}
              onBuild={onBuildPlan}
              onContinue={onContinueMsg}
            />
          );
        })
      )}
      {busy && (
        live.length > 0
          ? (
            <LiveTurn
              items={live}
              turnId={turnId}
              stopping={stopping}
              onStop={onStop}
            />
          )
          : (
            <ThinkingIndicator
              turnId={turnId}
              stopping={stopping}
              onStop={onStop}
            />
          )
      )}
    </>
  );
});

export function EmptyChat({ onPick }: { onPick: (q: string) => void }) {
  return (
    <div className="h-full flex flex-col items-center justify-center text-center px-6">
      <p className="text-[11px] text-brand-mute">Try:</p>
      <div className="mt-3 flex flex-col gap-1 w-full max-w-sm">
        {_STARTER_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onPick(q)}
            className="
              text-left text-[12px] px-2.5 py-1.5 rounded-md
              bg-brand-panel-raised border border-brand-border
              text-brand-mute hover:text-brand-text hover:border-brand-accent/40
              transition-colors
            "
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}

export const MessageBubble = memo(function MessageBubble({
  msg,
  liveBase,
  canBuild,
  canContinue,
  onBuild,
  onContinue,
}: {
  msg: UIMessage;
  liveBase?: string | null;
  canBuild?: boolean;
  canContinue?: boolean;
  onBuild?: () => void;
  onContinue?: (mode?: ChatMode) => void;
}) {
  const isUser = msg.role === 'user';
  const ModeIcon = msg.mode && msg.mode !== 'agent' ? MODES[msg.mode].icon : null;
  // User turns are short right-aligned notes. Évariste's answers read
  // as a document: full width, no bubble, a small signed header.
  return (
    <div className={isUser ? 'flex flex-col items-end gap-1' : 'space-y-1.5'}>
      {!isUser && (
        <div className="flex items-center gap-2 text-[11px] text-brand-mute">
          <span className="font-medium text-brand-text">Évariste</span>
          {ModeIcon && msg.mode && (
            <span className="inline-flex items-center gap-1 text-brand-violet">
              <ModeIcon size={10} /> {MODES[msg.mode].label}
            </span>
          )}
          {msg.turn_id && (
            <span className="font-mono text-[10px] text-brand-mute/80" title={`Job ID: ${msg.turn_id}`}>
              job #{msg.turn_id.slice(0, 8)}
            </span>
          )}
          {msg.interrupted && (
            <span className="rounded bg-brand-warning/15 px-1.5 py-0.5 text-[10px] text-brand-warning">
              {msg.finish_reason === 'cancelled' ? 'stopped' : 'paused mid-answer'}
            </span>
          )}
        </div>
      )}
      {isUser && msg.attachments && msg.attachments.length > 0 && (
        <AttachmentChips items={msg.attachments} />
      )}
      <div
        className={[
          'text-[13px] space-y-1.5',
          isUser
            ? 'max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2 bg-brand-panel-raised border border-brand-border text-brand-text'
            : 'pl-6',
        ].join(' ')}
      >
        {!isUser && msg.trace && msg.trace.length > 0 && <FinishedTrace items={msg.trace} />}
        {isUser ? (
          <div>
            <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
            {msg.turn_id && (
              <span className="mt-0.5 block text-right font-mono text-[9.5px] text-brand-mute/70" title={`Job ID: ${msg.turn_id}`}>
                job #{msg.turn_id.slice(0, 8)}
              </span>
            )}
          </div>
        ) : msg.content ? (
          <div className="ev-markdown">
            <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={chatMarkdown}>{msg.content}</ReactMarkdown>
          </div>
        ) : null}

        {/* Agent-apply footer: branch + changes list. */}
        {msg.tokens_saved ? (
          <p className="inline-flex items-center gap-1.5 text-[11px] text-brand-mute pt-1">
            <span className="w-1.5 h-1.5 rounded-full bg-brand-success" />
            Graph saved ~{formatTokens(msg.tokens_saved)} tokens
            {msg.seconds_saved ? ` · ${formatSavedTime(msg.seconds_saved)}` : ''}
          </p>
        ) : null}
        {msg.changes && msg.changes.length > 0 && (
          <ChangesBlock changes={msg.changes} />
        )}
        {msg.revisions && msg.revisions.length > 0 && (
          <ul className="text-[11px] text-brand-mute pt-1 border-t border-brand-border/50 space-y-0.5">
            {msg.revisions.map((rev) => (
              <li key={`${rev.repo}-${rev.sha}`}>
                <span className="text-brand-text">{rev.repo}</span>
                {' · '}
                <code>{rev.sha.slice(0, 7)}</code>
                {rev.message ? ` · ${rev.message}` : ''}
              </li>
            ))}
          </ul>
        )}
        {msg.preview_url ? (
          <a
            href={permanentLiveHref(msg.preview_url, liveBase ?? null)}
            target="_blank"
            rel="noreferrer"
            className="text-[11px] text-brand-accent"
          >
            Open this branch running live
          </a>
        ) : null}
        {msg.stashed && msg.stashed.length > 0 && (
          <p className="text-[11px] text-brand-warning">
            {MODES[msg.mode ?? 'ask'].label} mode does not change files: edits in {msg.stashed.join(', ')} were
            set aside with <code>git stash</code>.
          </p>
        )}
        {msg.routing && (
          <p className="text-[11px] text-brand-mute"
             title="The change map's cost, scored locally from span, callers, contracts and tests">
            {msg.routing.routed ? 'Routed to ' : 'Ran on '}
            <span className="text-brand-text">{msg.routing.model}</span>
            {' · '}{msg.routing.tier} change (score {msg.routing.score})
          </p>
        )}
        {msg.checks && msg.checks.length > 0 && (
          <ul className="text-[11px] text-brand-warning pt-1 border-t border-brand-border/50 space-y-0.5">
            {msg.checks.map((c) => <li key={c}>⚠ {c}</li>)}
          </ul>
        )}
        {canBuild && onBuild && (
          <button
            type="button"
            onClick={onBuild}
            className="mt-1 inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[12px] bg-brand-accent text-white hover:bg-brand-violet hover:text-brand-ink"
          >
            <Hammer size={12} /> Build this plan
          </button>
        )}
        {canContinue && onContinue && (
          <button
            type="button"
            onClick={() => onContinue(msg.mode)}
            className="mt-1 inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[12px] bg-brand-accent text-white hover:bg-brand-violet hover:text-brand-ink"
          >
            <Play size={12} /> Keep going
          </button>
        )}
      </div>
    </div>
  );
});

export const ChangesBlock = memo(function ChangesBlock({ changes }: { changes: FileChange[] }) {
  const [open, setOpen] = useState(false);
  const [openPath, setOpenPath] = useState<string | null>(null);
  const added = changes.reduce((s, c) => s + c.additions, 0);
  const removed = changes.reduce((s, c) => s + c.deletions, 0);
  return (
    <div className="pt-1 border-t border-brand-border/50">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between text-[11px] text-brand-mute hover:text-brand-text rounded px-1 -mx-1"
      >
        <span className="inline-flex items-center gap-1">
          <ChevronRight size={11} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
          {changes.length} file{changes.length === 1 ? '' : 's'} changed
        </span>
        <span>
          <span className="text-brand-success">+{added}</span>
          {' '}
          <span className="text-brand-danger">-{removed}</span>
        </span>
      </button>
      {open && (
        <ul className="mt-1 space-y-0.5 font-mono text-[11px]">
          {changes.map((c) => (
            <li key={c.path}>
              <button
                type="button"
                onClick={() => setOpenPath(openPath === c.path ? null : c.path)}
                className="w-full flex items-center justify-between gap-2 text-left hover:bg-brand-ink-raised/60 rounded px-1"
              >
                <span className="truncate text-brand-text">{c.path}</span>
                <span className="text-brand-mute flex-shrink-0">
                  <span className="text-brand-success">+{c.additions}</span>
                  {' '}
                  <span className="text-brand-danger">-{c.deletions}</span>
                </span>
              </button>
              {openPath === c.path && c.patch && (
                <pre className="mt-1 mb-2 max-h-48 overflow-auto whitespace-pre-wrap text-[10px] leading-snug text-brand-mute bg-brand-ink rounded p-2">
                  {c.patch}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

/**
 * Above a finished answer: which Évariste tools it used, always shown,
 * and the rest of the work folded into one line that opens the trace.
 */
export const FinishedTrace = memo(function FinishedTrace({ items }: { items: TraceItem[] }) {
  const [open, setOpen] = useState(false);
  const usage = evaristeUsage(items);
  const steps = items.filter((i) => i.kind === 'step').length;
  return (
    <div className="space-y-1.5">
      {usage.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[11px] text-brand-mute mr-0.5">Used Évariste</span>
          {usage.map((u) => <EvaristeChip key={u.tool} tool={u.tool} count={u.count} />)}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-[11.5px] text-brand-mute hover:text-brand-text"
      >
        <ChevronRight size={12} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
        {open ? 'Hide the work' : `Show the work · ${steps} ${steps === 1 ? 'step' : 'steps'}`}
      </button>
      {open && (
        <div className="pl-[18px] border-l border-brand-border/60 ml-1.5">
          <TraceView items={items} live={false} />
        </div>
      )}
    </div>
  );
});

/** The turn as it streams: steps folded, Évariste calls glowing, text revealed smoothly. */
export function LiveTurn({
  items,
  turnId,
  stopping,
  onStop,
}: {
  items: TraceItem[];
  turnId?: string;
  stopping?: boolean;
  onStop?: () => void;
}) {
  const last = items[items.length - 1];
  const quiet = last?.kind === 'thinking' || last?.kind === 'status';
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2 text-[11px] text-brand-mute">
        <span className="font-medium text-brand-text">Évariste</span>
        <Loader2 size={11} className="animate-spin text-brand-violet" />
        {quiet && <span>working…</span>}
        {turnId && (
          <span className="font-mono text-[10px] text-brand-mute/80" title={`Running job ID: ${turnId}`}>
            job #{turnId.slice(0, 8)}
          </span>
        )}
        {onStop && (
          <button
            type="button"
            disabled={stopping}
            onClick={onStop}
            title="Stop this working job"
            className="ml-auto inline-flex items-center gap-1 rounded-full border border-brand-danger/40 bg-brand-danger/10 px-2 py-0.5 text-[10.5px] font-medium text-brand-danger hover:bg-brand-danger hover:text-white transition-colors disabled:opacity-50"
          >
            <Square size={8} fill="currentColor" />
            <span>{stopping ? 'Stopping…' : 'Stop'}</span>
          </button>
        )}
      </div>
      <div className="pl-6">
        <TraceView items={items} live />
      </div>
    </div>
  );
}

export function ThinkingIndicator({
  turnId,
  stopping,
  onStop,
}: {
  turnId?: string;
  stopping?: boolean;
  onStop?: () => void;
}) {
  return (
    <div className="flex items-center gap-2 text-[12px] text-brand-mute">
      <span>Starting</span>
      <div className="flex gap-1 items-center">
        <span className="w-1 h-1 rounded-full bg-brand-violet animate-pulse-dot" />
        <span className="w-1 h-1 rounded-full bg-brand-violet animate-pulse-dot" style={{ animationDelay: '150ms' }} />
        <span className="w-1 h-1 rounded-full bg-brand-violet animate-pulse-dot" style={{ animationDelay: '300ms' }} />
      </div>
      {turnId && (
        <span className="font-mono text-[10px] text-brand-mute/80" title={`Running job ID: ${turnId}`}>
          job #{turnId.slice(0, 8)}
        </span>
      )}
      {onStop && (
        <button
          type="button"
          disabled={stopping}
          onClick={onStop}
          title="Stop this working job"
          className="ml-auto inline-flex items-center gap-1 rounded-full border border-brand-danger/40 bg-brand-danger/10 px-2 py-0.5 text-[10.5px] font-medium text-brand-danger hover:bg-brand-danger hover:text-white transition-colors disabled:opacity-50"
        >
          <Square size={8} fill="currentColor" />
          <span>{stopping ? 'Stopping…' : 'Stop'}</span>
        </button>
      )}
    </div>
  );
}
