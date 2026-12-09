/**
 * Findings tab: the audit's breaks and the agents' flags in one selectable table,
 * with live state transitions (Open → Investigating/Fixing → Investigated/Fixed).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, EyeOff, Flag, GitBranch, Loader2,
  MessageSquare, Search, Sparkles, Wrench, X,
} from 'lucide-react';

import { useApi, type AgentFlag, type AuditChain, type AuditReport } from '../../api/client';
import type { ChatMode } from '../../api/types';
import { Button } from '../../ui/Button';
import { askInChat, openChatInPane } from '../chat/askBus';
import { createChat, useChatHistory, type ChatSummary } from '../chat/chatStore';
import { SelectBox, useSelection } from './Bulk';
import { useProjectActivity } from './useProjectActivity';

const BREAK_LABEL: Record<string, string> = {
  fetch_without_route: 'Fetch with no route',
  no_frontend_caller: 'Route no screen calls',
  mutation_reaches_no_model: 'Write reaches no model',
  get_writes: 'GET that writes',
  model_unreached: 'Model no route reaches',
};

type Finding = {
  id: string;
  source: 'audit' | 'flag';
  kind: string;
  label: string;
  subject: string;
  handlerShort: string;
  /** One line under the subject: the chain, or the flag's detail. */
  context: string;
  at?: number;
};

type TrackedTask = {
  chatId: string;
  intent: 'investigate' | 'fix';
  startedAt: number;
  snapshot: Finding;
};

type FindingStatus = 'open' | 'investigating' | 'fixing' | 'investigated' | 'fixed';

/** ``repo::pkg.mod.fn`` → ``mod.fn``: the last two dotted parts. */
function short(id: string): string {
  const tail = id.split('::').pop() ?? id;
  return tail.split('.').slice(-2).join('.');
}

const list = (items: string[], empty: string) =>
  items.length === 0 ? empty : items.slice(0, 3).join(', ') + (items.length > 3 ? ` +${items.length - 3}` : '');

function fromChain(c: AuditChain, kind: string): Finding {
  const models = Object.entries(c.models).map(([m, op]) => `${m} (${op})`);
  const route = c.route ?? short(c.handler);
  const handlerShort = short(c.handler);
  const chain = `${list(c.ui.map(short), 'no UI')} → ${list(c.fetchers.map(short), 'no fetch')} → ` +
    `${handlerShort} → ${list(models, 'no model')}`;
  return {
    id: `audit:${c.handler}:${kind}`,
    source: 'audit',
    kind,
    label: BREAK_LABEL[kind] ?? kind.replace(/_/g, ' '),
    subject: route,
    handlerShort,
    context: chain,
  };
}

function fromFlag(f: AgentFlag): Finding {
  return {
    id: `flag:${f.id}`,
    source: 'flag',
    kind: f.kind,
    label: f.kind.replace(/_/g, ' '),
    subject: f.subject,
    handlerShort: f.tool ?? 'flag',
    context: f.detail ?? '',
    at: f.created_at,
  };
}

/** Hidden finding ids, per project, in this browser. */
function useHidden(projectId: string) {
  const key = `ev.findings.hidden.${projectId}`;
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as string[]); } catch { return new Set(); }
  });
  const save = (next: Set<string>) => { localStorage.setItem(key, JSON.stringify([...next])); setHidden(next); };
  return {
    hidden,
    hide: (id: string) => save(new Set([...hidden, id])),
    reset: () => save(new Set()),
  };
}

/** Tracked finding tasks (chatId + intent) per project so rows show live & resolved states. */
function useTrackedTasks(projectId: string) {
  const key = `ev.findings.tasks.${projectId}`;
  const [tasks, setTasks] = useState<Record<string, TrackedTask>>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, TrackedTask>;
    } catch {
      return {};
    }
  });
  const save = useCallback((next: Record<string, TrackedTask>) => {
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
    setTasks(next);
  }, [key]);

  const recordTasks = useCallback((items: Finding[], chatId: string, intent: 'investigate' | 'fix') => {
    const now = Date.now();
    setTasks((prev) => {
      const next = { ...prev };
      for (const f of items) {
        next[f.id] = { chatId, intent, startedAt: now, snapshot: f };
      }
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [key]);

  const dismissTask = useCallback((id: string) => {
    setTasks((prev) => {
      const next = { ...prev };
      delete next[id];
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [key]);

  return { tasks, save, recordTasks, dismissTask };
}

function suggestedBranchFor(items: Finding[], intent: 'investigate' | 'fix'): string {
  const prefix = intent === 'fix' ? 'fix' : 'investigate';
  const kinds = [...new Set(items.map((i) => i.kind))];
  const slug = kinds.length === 1
    ? kinds[0]!.replace(/_/g, '-')
    : 'findings';
  return `evariste/${prefix}-${slug}-${items.length}`;
}

/** Concise, human-readable Markdown prompt instead of raw internal chain dumps. */
function buildPrompt(items: Finding[], intent: 'investigate' | 'fix'): string {
  if (items.length === 1) {
    const f = items[0]!;
    const where = f.handlerShort && f.handlerShort !== f.subject ? ` (\`${f.handlerShort}\`)` : '';
    return intent === 'investigate'
      ? `Please investigate **\`${f.subject}\`** (*${f.label}*${where}).\n\nCheck whether this is an intentional design choice or a missing link, and outline a concise plan to address it.`
      : `Please fix **\`${f.subject}\`** (*${f.label}*${where}) and verify the route and frontend callers match.`;
  }

  // Group findings cleanly by category label so multi-finding prompts read like a crisp brief.
  const byLabel = new Map<string, Finding[]>();
  for (const f of items) {
    const group = byLabel.get(f.label) ?? [];
    group.push(f);
    byLabel.set(f.label, group);
  }

  const sections: string[] = [];
  for (const [label, group] of byLabel.entries()) {
    const preview = group
      .slice(0, 8)
      .map((f) => `\`${f.subject}\``)
      .join(', ');
    const more = group.length > 8 ? ` *(+${group.length - 8} more)*` : '';
    sections.push(`- **${label}** (${group.length}): ${preview}${more}`);
  }

  const body = sections.join('\n');
  return intent === 'investigate'
    ? `Please investigate these **${items.length} findings**:\n\n${body}\n\nGroup shared root causes, distinguish genuine gaps from intentional endpoints, and write a concise, ordered plan.`
    : `Please resolve these **${items.length} findings**:\n\n${body}\n\nFix each genuine break cleanly and verify the routes and frontend callers after editing.`;
}

/** Header chip shown in ProjectDetail so ongoing background chats are visible from any tab. */
export function OngoingChatsChip({ projectId }: { projectId: string }) {
  const history = useChatHistory(projectId);
  const running = history.chats.filter((c) => c.busy);
  const [open, setOpen] = useState(false);

  if (history.chats.length === 0) return null;
  const hasRunning = running.length > 0;
  if (!hasRunning && history.chats.length <= 1 && (history.chats[0]?.messageCount ?? 0) === 0) {
    return null;
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          if (running.length === 1) {
            openChatInPane({ projectId, chatId: running[0]!.id });
          } else {
            setOpen((v) => !v);
          }
        }}
        className={
          'h-7 px-2.5 rounded-full border text-[12px] inline-flex items-center gap-1.5 transition-colors ' +
          (hasRunning
            ? 'border-brand-violet/60 bg-brand-violet/15 text-brand-violet hover:bg-brand-violet/25'
            : 'border-brand-border bg-brand-panel text-brand-mute hover:text-brand-text')
        }
        title={hasRunning ? 'Click to view ongoing background chat' : 'View recent project chats'}
      >
        {hasRunning ? (
          <Loader2 size={12} className="animate-spin text-brand-violet" />
        ) : (
          <MessageSquare size={12} />
        )}
        <span>
          {hasRunning
            ? `${running.length} ongoing ${running.length === 1 ? 'chat' : 'chats'}`
            : `Chats · ${history.chats.length}`}
        </span>
      </button>

      {open && (
        <div
          onMouseLeave={() => setOpen(false)}
          className="absolute right-0 top-8 z-30 w-80 rounded-lg border border-brand-border bg-brand-panel-raised shadow-elev-3 p-1.5 space-y-1"
        >
          <div className="px-2 py-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-brand-mute">
            <span>Ongoing &amp; Recent Chats</span>
            <button type="button" onClick={() => setOpen(false)} className="hover:text-brand-text">
              <X size={11} />
            </button>
          </div>
          {history.chats.slice(0, 8).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setOpen(false);
                openChatInPane({ projectId, chatId: c.id });
              }}
              className="w-full rounded px-2.5 py-2 text-left hover:bg-white/[0.05] transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                {c.busy ? (
                  <span className="w-2 h-2 rounded-full bg-brand-violet animate-pulse shrink-0" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-brand-mute/40 shrink-0" />
                )}
                <span className="text-[12px] text-brand-text truncate flex-1">{c.title}</span>
                {c.busy && <span className="text-[10px] text-brand-violet uppercase">running</span>}
              </div>
              {c.statusText && (
                <p className="mt-0.5 pl-3.5 text-[10.5px] font-mono text-brand-violet truncate">
                  {c.statusText}
                </p>
              )}
              {c.branch && (
                <p className="mt-0.5 pl-3.5 text-[10px] font-mono text-brand-mute truncate">
                  {c.branch}
                </p>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function FindingsPanel({ projectId }: { projectId: string }) {
  const api = useApi();
  const [report, setReport] = useState<AuditReport | null>(null);
  const [flags, setFlags] = useState<AgentFlag[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>('all');
  const [showHealthy, setShowHealthy] = useState(false);
  const [pendingModal, setPendingModal] = useState<{
    items: Finding[];
    intent: 'investigate' | 'fix';
  } | null>(null);
  const { hidden, hide, reset } = useHidden(projectId);
  const { tasks, recordTasks, dismissTask } = useTrackedTasks(projectId);
  const history = useChatHistory(projectId);
  const { focus } = useProjectActivity(projectId);
  const runningChats = useMemo(() => history.chats.filter((c) => c.busy), [history.chats]);
  const chatById = useMemo(
    () => new Map(history.chats.map((c) => [c.id, c])),
    [history.chats],
  );

  const loadAudit = useCallback(() => {
    api.getProjectAudit(projectId)
      .then((r) => setReport(r))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    api.getProjectFlags(projectId)
      .then((rows) => setFlags(rows))
      .catch(() => setFlags([]));
  }, [api, projectId]);

  useEffect(() => {
    setReport(null);
    setFlags(null);
    loadAudit();
  }, [loadAudit]);

  // Automatically re-fetch audit when a chat turn finishes or the graph updates.
  const prevRunningCount = useRef(runningChats.length);
  useEffect(() => {
    if (focus?.type === 'done' || focus?.type === 'graph') {
      loadAudit();
    }
  }, [focus, loadAudit]);
  useEffect(() => {
    if (prevRunningCount.current > 0 && runningChats.length < prevRunningCount.current) {
      loadAudit();
    }
    prevRunningCount.current = runningChats.length;
  }, [runningChats.length, loadAudit]);

  const activeAuditFindings = useMemo<Finding[]>(() => [
    ...(report?.chains ?? []).flatMap((c) => c.breaks.map((b) => fromChain(c, b))),
    ...(flags ?? []).map(fromFlag),
  ], [report, flags]);

  const activeIdSet = useMemo(
    () => new Set(activeAuditFindings.map((f) => f.id)),
    [activeAuditFindings],
  );

  // Merge active findings with tracked findings that were resolved (no longer in activeAuditFindings).
  const allWithResolved = useMemo<Finding[]>(() => {
    const out = [...activeAuditFindings];
    for (const [id, task] of Object.entries(tasks)) {
      if (!activeIdSet.has(id) && task.snapshot) {
        out.push(task.snapshot);
      }
    }
    return out;
  }, [activeAuditFindings, activeIdSet, tasks]);

  const statusOf = useCallback((f: Finding): { status: FindingStatus; chatId?: string } => {
    const task = tasks[f.id];
    const goneFromAudit = !activeIdSet.has(f.id);
    if (!task) {
      return goneFromAudit ? { status: 'fixed' } : { status: 'open' };
    }
    const chat = chatById.get(task.chatId);
    if (chat?.busy) {
      return {
        status: task.intent === 'fix' ? 'fixing' : 'investigating',
        chatId: task.chatId,
      };
    }
    if (goneFromAudit || (task.intent === 'fix' && chat && chat.messageCount >= 2)) {
      return { status: 'fixed', chatId: task.chatId };
    }
    if (chat && chat.messageCount >= 2) {
      return { status: 'investigated', chatId: task.chatId };
    }
    return { status: 'open', chatId: task.chatId };
  }, [tasks, activeIdSet, chatById]);

  const open = useMemo(
    () => allWithResolved.filter((f) => !hidden.has(f.id)),
    [allWithResolved, hidden],
  );
  const counts = useMemo(
    () =>
      open.reduce<Record<string, { label: string; n: number; source: Finding['source'] }>>((acc, f) => {
        acc[f.kind] = { label: f.label, n: (acc[f.kind]?.n ?? 0) + 1, source: f.source };
        return acc;
      }, {}),
    [open],
  );
  const resolvedCount = useMemo(
    () => open.filter((f) => {
      const st = statusOf(f).status;
      return st === 'fixed' || st === 'investigated';
    }).length,
    [open, statusOf],
  );
  const shown = useMemo(
    () =>
      open.filter((f) => {
        if (filter === 'all') return true;
        if (filter === '__resolved__') {
          const st = statusOf(f).status;
          return st === 'fixed' || st === 'investigated';
        }
        return f.kind === filter;
      }),
    [open, filter, statusOf],
  );
  const shownIds = useMemo(() => shown.map((f) => f.id), [shown]);
  const pick = useSelection(shownIds);
  const pickedFindings = useMemo(
    () => (pick.selected.length > 0 ? shown.filter((f) => pick.has(f.id)) : shown),
    [shown, pick],
  );
  const healthy = (report?.chains ?? []).filter((c) => c.breaks.length === 0);

  if (error) return <p className="text-[13px] text-brand-danger">{error}</p>;
  if (!report || !flags) return <p className="text-[12px] text-brand-mute">Auditing the graph…</p>;
  if (!report.version && flags.length === 0) {
    return <p className="text-[13px] text-brand-mute">No graph yet. Rescan the project, then come back.</p>;
  }

  const s = report.summary;
  return (
    <div className="max-w-5xl space-y-4">
      {runningChats.length > 0 && (
        <OngoingChatsBanner
          projectId={projectId}
          chats={runningChats}
        />
      )}

      <p className="text-[12.5px] text-brand-mute">
        {s.routes} routes · {s.models} models · <span className="text-brand-text">{s.routes_with_front}/{s.routes}</span> called
        by a screen · <span className="text-brand-text">{s.routes_with_db}/{s.routes}</span> reach the database
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <Chip on={filter === 'all'} onClick={() => setFilter('all')}>All · {open.length}</Chip>
        {resolvedCount > 0 && (
          <Chip on={filter === '__resolved__'} onClick={() => setFilter('__resolved__')}>
            <CheckCircle2 size={10} className="text-emerald-400" /> Resolved · {resolvedCount}
          </Chip>
        )}
        {Object.entries(counts).map(([kind, c]) => (
          <Chip key={kind} on={filter === kind} onClick={() => setFilter(kind)}>
            {c.source === 'flag' ? <Flag size={10} /> : <AlertTriangle size={10} />} {c.label} · {c.n}
          </Chip>
        ))}
        {hidden.size > 0 && (
          <button type="button" onClick={reset} className="ml-auto text-[11.5px] text-brand-mute hover:text-brand-text">
            Show {hidden.size} hidden
          </button>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="flex items-center gap-2 text-[13px] text-brand-mute">
          <CheckCircle2 size={14} className="text-brand-success" /> Nothing to fix here.
        </p>
      ) : (
        <div className="rounded-lg border border-brand-border overflow-hidden divide-y divide-brand-border">
          {/* Select all + Bulk Investigate / Fix toolbar */}
          <div className="px-3 py-2 bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2.5 text-[12px] text-brand-mute cursor-pointer select-none hover:text-brand-text">
              <SelectBox
                checked={pick.all}
                mixed={!pick.all && pick.selected.length > 0}
                onChange={pick.toggleAll}
                label="Select all findings"
              />
              <span>
                {pick.all ? 'All selected' : 'Select all'} ({shown.length})
              </span>
              {pick.selected.length > 0 && !pick.all && (
                <span className="text-brand-accent">· {pick.selected.length} selected</span>
              )}
              {pick.selected.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); pick.clear(); }}
                  className="text-[11px] text-brand-mute hover:text-brand-text underline ml-1"
                >
                  Clear
                </button>
              )}
            </label>

            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                icon={<Search size={12} />}
                onClick={() => setPendingModal({ items: pickedFindings, intent: 'investigate' })}
              >
                Investigate {pick.selected.length > 0 ? `(${pick.selected.length})` : `all (${shown.length})`}
              </Button>
              <Button
                size="sm"
                variant="primary"
                icon={<Wrench size={12} />}
                onClick={() => setPendingModal({ items: pickedFindings, intent: 'fix' })}
              >
                Fix {pick.selected.length > 0 ? `(${pick.selected.length})` : `all (${shown.length})`}
              </Button>
            </div>
          </div>

          <ul className="divide-y divide-brand-border">
            {shown.map((f) => {
              const st = statusOf(f);
              return (
                <FindingRow
                  key={f.id}
                  finding={f}
                  status={st.status}
                  chatId={st.chatId}
                  selected={pick.has(f.id)}
                  onSelect={() => pick.toggle(f.id)}
                  onOpenChat={st.chatId ? () => openChatInPane({ projectId, chatId: st.chatId! }) : undefined}
                  onInvestigate={() => setPendingModal({ items: [f], intent: 'investigate' })}
                  onFix={() => setPendingModal({ items: [f], intent: 'fix' })}
                  onHide={() => {
                    hide(f.id);
                    dismissTask(f.id);
                  }}
                />
              );
            })}
          </ul>
        </div>
      )}

      {pendingModal && (
        <LaunchFindingsModal
          projectId={projectId}
          items={pendingModal.items}
          initialIntent={pendingModal.intent}
          onClose={() => setPendingModal(null)}
          onLaunched={(chatId, intent) => {
            recordTasks(pendingModal.items, chatId, intent);
            setPendingModal(null);
            pick.clear();
          }}
        />
      )}

      {report.next.length > 0 && (
        <ul className="space-y-1 text-[12px] text-brand-mute">
          {report.next.map((n) => <li key={n}>· {n}</li>)}
        </ul>
      )}

      {healthy.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowHealthy((v) => !v)}
                  className="text-[12px] text-brand-mute hover:text-brand-text">
            {showHealthy ? 'Hide' : 'Show'} {healthy.length} healthy routes
          </button>
          {showHealthy && (
            <ul className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-0.5 text-[11.5px] font-mono text-brand-mute">
              {healthy.map((c) => (
                <li key={c.handler} className="truncate" title={c.handler}>
                  <CheckCircle2 size={10} className="inline mr-1 text-brand-success" />{c.route ?? short(c.handler)}
                </li>
              ))}
              {report.truncated > 0 && <li>+{report.truncated} more</li>}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function OngoingChatsBanner({
  projectId,
  chats,
}: {
  projectId: string;
  chats: ChatSummary[];
}) {
  return (
    <div className="rounded-lg border border-brand-violet/40 bg-brand-violet/10 px-3.5 py-2.5 space-y-2 animate-fade-up">
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="inline-flex items-center gap-2 font-medium text-brand-text">
          <Loader2 size={13} className="animate-spin text-brand-violet" />
          Ongoing background {chats.length === 1 ? 'investigation' : `investigations (${chats.length})`}
        </span>
        <span className="text-[11px] text-brand-mute">Click any chat to watch live progress</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {chats.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => openChatInPane({ projectId, chatId: c.id })}
            className="px-3 py-1.5 rounded-md border border-brand-violet/40 bg-brand-panel hover:bg-brand-panel-raised text-left flex items-center gap-2.5 max-w-md transition-colors"
          >
            <span className="w-2 h-2 rounded-full bg-brand-violet animate-pulse shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[12px] text-brand-text">
                <span className="truncate font-medium">{c.title}</span>
                {c.branch && (
                  <code className="text-[10.5px] font-mono text-brand-mute shrink-0">{c.branch}</code>
                )}
              </div>
              {c.statusText && (
                <p className="text-[10.5px] font-mono text-brand-violet truncate">{c.statusText}</p>
              )}
            </div>
            <span className="ml-2 text-[11px] text-brand-accent shrink-0">Open →</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function LaunchFindingsModal({
  projectId,
  items,
  initialIntent,
  onClose,
  onLaunched,
}: {
  projectId: string;
  items: Finding[];
  initialIntent: 'investigate' | 'fix';
  onClose: () => void;
  onLaunched: (chatId: string, intent: 'investigate' | 'fix') => void;
}) {
  const [intent, setIntent] = useState<'investigate' | 'fix'>(initialIntent);
  const [useNewBranch, setUseNewBranch] = useState(true);
  const [branchName, setBranchName] = useState(() => suggestedBranchFor(items, initialIntent));

  useEffect(() => {
    setBranchName(suggestedBranchFor(items, intent));
  }, [items, intent]);

  const mode: ChatMode = intent === 'fix' ? 'agent' : 'plan';

  const startBackgroundWork = () => {
    const chatId = createChat(projectId);
    const prompt = buildPrompt(items, intent);
    askInChat({
      projectId,
      chatId,
      mode,
      text: prompt,
      newChat: true,
      branchName: useNewBranch && branchName.trim() ? branchName.trim() : undefined,
    });
    onLaunched(chatId, intent);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-xl border border-brand-border bg-brand-panel-raised shadow-elev-3 p-5 space-y-4 animate-fade-up">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-[15px] font-semibold text-brand-text flex items-center gap-2">
              <Sparkles size={15} className="text-brand-violet" />
              {intent === 'investigate' ? 'Investigate' : 'Fix'} {items.length}{' '}
              {items.length === 1 ? 'finding' : 'findings'} in background
            </h3>
            <p className="text-[12px] text-brand-mute">
              Starts a new dedicated chat session and updates each finding&apos;s state as it finishes.
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-brand-mute hover:text-brand-text">
            <X size={15} />
          </button>
        </div>

        {/* Token & large-change warning */}
        <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3.5 py-2.5 text-[12px] text-amber-200 space-y-1">
          <p className="font-medium flex items-center gap-1.5">
            <AlertTriangle size={13} className="text-amber-300 shrink-0" />
            Token usage &amp; multi-file changes
          </p>
          <p className="text-amber-200/85 leading-relaxed">
            Running {items.length > 1 ? `all ${items.length} selected findings` : 'this finding'} will walk
            routes, services, and frontend callers across your repositories. It may consume significant
            tokens and produce large changes — isolating the work on a new branch is strongly recommended.
          </p>
        </div>

        {/* Mode toggle: Investigate (plan) vs Fix (agent) */}
        <div className="space-y-1.5">
          <label className="text-[11px] uppercase tracking-wider text-brand-mute">Action</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setIntent('investigate')}
              className={
                'p-2.5 rounded-lg border text-left transition-colors ' +
                (intent === 'investigate'
                  ? 'border-brand-accent bg-brand-accent/15 text-brand-text'
                  : 'border-brand-border bg-brand-ink text-brand-mute hover:text-brand-text')
              }
            >
              <div className="text-[12.5px] font-medium flex items-center gap-1.5">
                <Search size={12} /> Investigate &amp; Plan
              </div>
              <p className="mt-0.5 text-[11px] text-brand-mute">
                Trace root causes and build a concrete plan before touching files.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setIntent('fix')}
              className={
                'p-2.5 rounded-lg border text-left transition-colors ' +
                (intent === 'fix'
                  ? 'border-brand-accent bg-brand-accent/15 text-brand-text'
                  : 'border-brand-border bg-brand-ink text-brand-mute hover:text-brand-text')
              }
            >
              <div className="text-[12.5px] font-medium flex items-center gap-1.5">
                <Wrench size={12} /> Investigate &amp; Fix
              </div>
              <p className="mt-0.5 text-[11px] text-brand-mute">
                Investigate each break and apply code fixes directly on the branch.
              </p>
            </button>
          </div>
        </div>

        {/* Suggested new branch */}
        <div className="space-y-2 rounded-lg border border-brand-border bg-brand-ink/60 p-3">
          <label className="flex items-center gap-2 text-[12.5px] text-brand-text cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useNewBranch}
              onChange={(e) => setUseNewBranch(e.target.checked)}
              className="accent-[#8b7cff]"
            />
            <GitBranch size={13} className="text-brand-accent" />
            <span>Create and switch to a new branch for this chat (recommended)</span>
          </label>
          {useNewBranch && (
            <input
              type="text"
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="evariste/investigate-findings"
              spellCheck={false}
              className="w-full h-8 px-2.5 rounded-md border border-brand-border bg-brand-panel font-mono text-[12px] text-brand-text focus:outline-none focus:border-brand-accent"
            />
          )}
        </div>

        {/* Preview of selected findings */}
        <div className="max-h-32 overflow-y-auto rounded-md border border-brand-border/70 bg-brand-ink/40 px-3 py-2 space-y-1 text-[11.5px]">
          {items.slice(0, 10).map((f) => (
            <div key={f.id} className="flex items-center gap-2 truncate">
              <span className="text-brand-text font-medium shrink-0">{f.label}</span>
              <code className="font-mono text-brand-mute truncate">{f.subject}</code>
            </div>
          ))}
          {items.length > 10 && (
            <div className="text-brand-mute">+{items.length - 10} more findings…</div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" icon={<Sparkles size={12} />} onClick={startBackgroundWork}>
            Start new chat &amp; run in background
          </Button>
        </div>
      </div>
    </div>
  );
}

function FindingRow({
  finding: f,
  status,
  chatId,
  selected,
  onSelect,
  onOpenChat,
  onInvestigate,
  onFix,
  onHide,
}: {
  finding: Finding;
  status: FindingStatus;
  chatId?: string;
  selected: boolean;
  onSelect: () => void;
  onOpenChat?: () => void;
  onInvestigate: () => void;
  onFix: () => void;
  onHide: () => void;
}) {
  const isRunning = status === 'investigating' || status === 'fixing';
  const isResolved = status === 'fixed' || status === 'investigated';

  return (
    <li
      className={
        'group px-3 py-2 flex items-start gap-3 text-[12.5px] transition-colors ' +
        (isResolved
          ? 'bg-emerald-500/[0.04]'
          : isRunning
            ? 'bg-brand-violet/[0.06]'
            : selected
              ? 'bg-brand-accent/[0.06]'
              : 'hover:bg-white/[0.02]')
      }
    >
      <div className="pt-0.5">
        <SelectBox
          checked={selected}
          onChange={onSelect}
          label={`Select ${f.label} ${f.subject}`}
        />
      </div>
      {isResolved ? (
        <CheckCircle2 size={14} className="mt-0.5 flex-shrink-0 text-emerald-400" />
      ) : isRunning ? (
        <Loader2 size={14} className="mt-0.5 flex-shrink-0 animate-spin text-brand-violet" />
      ) : f.source === 'flag' ? (
        <Flag size={13} className="mt-0.5 flex-shrink-0 text-sky-300" />
      ) : (
        <AlertTriangle size={13} className="mt-0.5 flex-shrink-0 text-brand-warning" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className={`flex-shrink-0 ${isResolved ? 'text-brand-mute line-through' : 'text-brand-text'}`}>
            {f.label}
          </span>
          <code className="font-mono text-[12px] text-brand-mute truncate">{f.subject}</code>
          {status === 'fixing' && (
            <span className="px-2 py-0.5 rounded-full bg-brand-violet/15 border border-brand-violet/40 text-[10.5px] text-brand-violet">
              Fixing in chat…
            </span>
          )}
          {status === 'investigating' && (
            <span className="px-2 py-0.5 rounded-full bg-brand-violet/15 border border-brand-violet/40 text-[10.5px] text-brand-violet">
              Investigating…
            </span>
          )}
          {status === 'fixed' && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-[10.5px] text-emerald-300">
              Fixed
            </span>
          )}
          {status === 'investigated' && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-[10.5px] text-emerald-300">
              Investigated
            </span>
          )}
          {f.at && <span className="ml-auto text-[11px] text-brand-mute flex-shrink-0">{new Date(f.at * 1000).toLocaleDateString()}</span>}
        </div>
        {f.context && <p className="mt-0.5 text-[11.5px] text-brand-mute font-mono truncate" title={f.context}>{f.context}</p>}
      </div>
      <div className="flex items-center gap-1 flex-shrink-0 opacity-85 group-hover:opacity-100">
        {chatId && onOpenChat && (
          <Action onClick={onOpenChat} title="Open the conversation for this finding">
            <MessageSquare size={12} className="text-brand-violet" /> View chat
          </Action>
        )}
        <Action onClick={onInvestigate} title="Investigate this finding in a new background chat">
          <Search size={12} /> Investigate
        </Action>
        <Action onClick={onFix} title="Fix this finding on a new branch in the background">
          <Wrench size={12} /> Fix
        </Action>
        <Action onClick={onHide} title="Dismiss this finding">
          <EyeOff size={12} />
        </Action>
      </div>
    </li>
  );
}

function Action({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="h-6 px-2 rounded border border-brand-border bg-brand-panel inline-flex items-center gap-1 text-[11.5px] text-brand-mute hover:text-brand-text hover:border-brand-accent/50"
    >
      {children}
    </button>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-6 px-2.5 rounded-full text-[11.5px] inline-flex items-center gap-1 border transition-colors ${
        on
          ? 'border-brand-accent/60 bg-brand-accent/15 text-brand-text'
          : 'border-brand-border text-brand-mute hover:text-brand-text'
      }`}
    >
      {children}
    </button>
  );
}
