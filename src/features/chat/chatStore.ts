/**
 * Per-project chat state that outlives the chat pane.
 *
 * The pane only mounts on a project page, so React state there vanished
 * on every navigation: the transcript, the branch, the queue, and the
 * reply of a turn still running. This store keeps them per project in
 * memory and in ``localStorage``; a turn that finishes while the pane is
 * gone still writes its answer here.
 *
 * TypeScript / React notes:
 *   * ``useSyncExternalStore(subscribe, getSnapshot)`` is React's hook
 *     for state that lives outside React: React calls ``subscribe`` to
 *     be told about changes and ``getSnapshot`` to read the value.
 *     The snapshot must be the *same object* until something changes,
 *     which is why ``update`` replaces the project's object instead of
 *     mutating it.
 *   * ``Partial<T>`` is ``T`` with every field optional, the shape of a patch.
 */
import { useCallback, useSyncExternalStore } from 'react';

import type { ChatMode, ChatTurnState } from '../../api/types';
import type { BranchChoice } from './BranchPicker';
import type { Joined } from './Attachments';
import type { TraceItem } from './Trace';

export type StoredMessage = {
  role: 'user' | 'assistant';
  content: string;
  trace?: TraceItem[];
  changes?: { path: string; additions: number; deletions: number;
              status: 'added' | 'modified' | 'deleted' | 'renamed'; patch?: string }[];
  tokens_saved?: number;
  seconds_saved?: number;
  revisions?: { repo: string; sha: string; message: string }[];
  preview_url?: string | null;
  mode?: ChatMode;
  attachments?: Joined[];
  stashed?: string[];
  project_id?: string;
  /** The model that ran the turn and the local score that picked it. */
  routing?: { model: string; tier: string; score: number; routed: boolean } | null;
  /** Front-to-back findings on what the turn touched. */
  checks?: string[];
  /** Server job / turn identifier so reload & continue track this turn. */
  turn_id?: string;
  /** True when the turn stopped mid-answer and can continue. */
  interrupted?: boolean;
  finish_reason?: string;
};

export type QueuedTurn = { id: number; text: string; mode: ChatMode; attachments: Joined[] };

export type ChatState = {
  messages: StoredMessage[];
  branch: string | null;
  choice: BranchChoice;
  queue: QueuedTurn[];
  /** A turn is in flight in this tab. Not saved; ``turn`` is. */
  busy: boolean;
  /** The turn sent and not answered yet. Saved: after a reload the chat
   *  reads it back from the server and carries on. */
  turn: { id: string; mode: ChatMode } | null;
  /** The streamed trace of the turn in flight. Not saved. */
  live: TraceItem[];
  error: string | null;
  draft: string;
};

export type ChatSummary = {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
  /** True while a turn is actively running in this conversation. */
  busy: boolean;
  /** Branch associated with this conversation, if any. */
  branch: string | null;
  /** Mode of the active or latest turn. */
  mode: ChatMode | null;
  /** Latest streamed step/status while running. */
  statusText: string | null;
};

type ChatSession = {
  id: string;
  createdAt: number;
  updatedAt: number;
  state: ChatState;
};

type ProjectChats = {
  activeId: string;
  sessions: ChatSession[];
  summaries: ChatSummary[];
};

const emptyChat = (): ChatState => ({
  messages: [], branch: null, choice: { kind: 'new' }, queue: [],
  busy: false, turn: null, live: [], error: null, draft: '',
});
const LEGACY_KEY = (projectId: string) => `evariste.chat.${projectId}`;
const KEY = (projectId: string) => `evariste.chats.${projectId}`;
const DRAFT_KEY = (projectId: string, chatId: string) => `evariste.draft.${projectId}.${chatId}`;
// A long conversation is trimmed to its tail; the patches are the heavy part.
const MAX_SAVED = 60;
const MAX_CHATS = 40;
// Keep localStorage small and fast; the server DB holds full cross-device history.
const MAX_PERSISTED_CHATS = 15;
const MAX_PERSISTED_TRACES = 6;

const projects = new Map<string, ProjectChats>();
const listeners = new Map<string, Set<() => void>>();
const pendingSaves = new Map<string, { timer: number; project: ProjectChats }>();

/** Read a chat's composer draft from its tiny dedicated localStorage key. */
export function loadDraft(projectId: string, chatId: string): string {
  try {
    return localStorage.getItem(DRAFT_KEY(projectId, chatId)) ?? getChat(projectId, chatId).draft ?? '';
  } catch {
    return getChat(projectId, chatId).draft ?? '';
  }
}

/** Save a chat's composer draft without touching or serializing the chat history blob. */
export function saveDraft(projectId: string, chatId: string, draft: string): void {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY(projectId, chatId), draft);
    else localStorage.removeItem(DRAFT_KEY(projectId, chatId));
  } catch { /* ignore quota errors for drafts */ }
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `chat-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function restored(saved: Partial<ChatState>): ChatState {
  const keepLive = Boolean(saved.turn) && Array.isArray(saved.live) ? saved.live : [];
  return { ...emptyChat(), ...saved, busy: false, live: keepLive, error: null };
}

function titleOf(session: ChatSession): string {
  const first = session.state.messages.find((m) => m.role === 'user')?.content.trim();
  if (!first) return 'New chat';
  return first.length > 42 ? `${first.slice(0, 42).trimEnd()}…` : first;
}

function liveStatusOf(state: ChatState): string | null {
  if (!state.busy && !state.turn) return null;
  for (let i = state.live.length - 1; i >= 0; i--) {
    const item = state.live[i];
    if (!item) continue;
    if (item.kind === 'step') return `${item.tool} ${item.target}`.trim();
    if (item.kind === 'status' && item.text.trim()) return item.text.trim();
  }
  return 'Working in background…';
}

function branchLabelOf(state: ChatState): string | null {
  if (state.branch) return state.branch;
  if (state.choice.kind === 'new' && state.choice.name) {
    return state.choice.name.startsWith('evariste/')
      ? state.choice.name
      : `evariste/${state.choice.name}`;
  }
  return null;
}

function summariesOf(sessions: ChatSession[]): ChatSummary[] {
  return [...sessions]
    .sort((a, b) => {
      const aBusy = a.state.busy || Boolean(a.state.turn) ? 1 : 0;
      const bBusy = b.state.busy || Boolean(b.state.turn) ? 1 : 0;
      if (aBusy !== bBusy) return bBusy - aBusy;
      return b.updatedAt - a.updatedAt;
    })
    .map((s) => {
      const isBusy = s.state.busy || Boolean(s.state.turn);
      const lastMsg = s.state.messages[s.state.messages.length - 1];
      return {
        id: s.id,
        title: titleOf(s),
        updatedAt: s.updatedAt,
        messageCount: s.state.messages.length,
        busy: isBusy,
        branch: branchLabelOf(s.state),
        mode: s.state.turn?.mode ?? lastMsg?.mode ?? null,
        statusText: liveStatusOf(s.state),
      };
    });
}

function oneProject(state = emptyChat()): ProjectChats {
  const now = Date.now();
  const session = { id: newId(), createdAt: now, updatedAt: now, state };
  return { activeId: session.id, sessions: [session], summaries: summariesOf([session]) };
}

function load(projectId: string): ProjectChats {
  try {
    const raw = localStorage.getItem(KEY(projectId));
    if (raw) {
      const saved = JSON.parse(raw) as {
        activeId?: string;
        sessions?: Array<Omit<ChatSession, 'state'> & { state: Partial<ChatState> }>;
      };
      const sessions = (saved.sessions ?? []).map((s) => ({ ...s, state: restored(s.state) }));
      if (sessions.length > 0) {
        const activeId = sessions.some((s) => s.id === saved.activeId)
          ? saved.activeId!
          : sessions[0].id;
        return { activeId, sessions, summaries: summariesOf(sessions) };
      }
    }
    // Migrate the former one-chat-per-project record in place.
    const legacy = localStorage.getItem(LEGACY_KEY(projectId));
    if (legacy) {
      const project = oneProject(restored(JSON.parse(legacy) as Partial<ChatState>));
      localStorage.removeItem(LEGACY_KEY(projectId));
      return project;
    }
    return oneProject();
  } catch {
    return oneProject();
  }
}

// Image previews are data URLs; the file itself stays on the server.
const lean = (files?: Joined[]) => files?.map(({ preview: _p, ...rest }) => rest);
// Unified diff patches can be hundreds of KB per turn; keep file names and stats only in localStorage.
const leanChanges = (changes?: StoredMessage['changes']) =>
  changes?.map(({ patch: _patch, ...rest }) => rest);

function leanState(s: ChatState, limit = MAX_SAVED): Partial<ChatState> {
  const { branch, choice, turn } = s;
  const tail = s.messages.slice(-limit);
  const traceCutoff = Math.max(0, tail.length - MAX_PERSISTED_TRACES);
  const messages = tail.map((m, idx) => ({
    ...m,
    ...(m.attachments ? { attachments: lean(m.attachments) } : {}),
    ...(m.changes ? { changes: leanChanges(m.changes) } : {}),
    ...(idx < traceCutoff && m.trace ? { trace: undefined } : {}),
  }));
  const queue = s.queue.map((q) => ({ ...q, attachments: lean(q.attachments) ?? [] }));
  const live = turn && s.live.length > 0 ? s.live.slice(-40) : undefined;
  return { messages, branch, choice, queue, turn, ...(live ? { live } : {}) };
}

function writeNow(projectId: string, project: ProjectChats): void {
  const payload = {
    activeId: project.activeId,
    sessions: project.sessions.slice(0, MAX_PERSISTED_CHATS).map((s) => ({
      id: s.id,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      state: leanState(s.state),
    })),
  };
  try {
    localStorage.setItem(KEY(projectId), JSON.stringify(payload));
  } catch {
    // Storage full: retain every chat title, but keep a shorter, trace-free tail.
    try {
      localStorage.setItem(KEY(projectId), JSON.stringify({
        activeId: project.activeId,
        sessions: project.sessions.slice(0, MAX_PERSISTED_CHATS).map((s) => ({
          id: s.id,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          state: {
            ...leanState(s.state, Math.floor(MAX_SAVED / 2)),
            messages: s.state.messages.slice(-Math.floor(MAX_SAVED / 2))
              .map((m) => ({
                ...m,
                trace: undefined,
                changes: leanChanges(m.changes),
                attachments: lean(m.attachments),
              })),
          },
        })),
      }));
    } catch { /* Keep the in-memory conversations for this tab. */ }
  }
}

/** Flush any debounced localStorage writes immediately (called on beforeunload). */
export function flushSavedChats(): void {
  for (const [projectId, entry] of pendingSaves.entries()) {
    window.clearTimeout(entry.timer);
    writeNow(projectId, entry.project);
  }
  pendingSaves.clear();
}

/** Schedule localStorage persistence off the active interaction frame so typing
 *  and streaming never freeze the browser main thread. */
function save(projectId: string, project: ProjectChats): void {
  const existing = pendingSaves.get(projectId);
  if (existing) window.clearTimeout(existing.timer);
  const timer = window.setTimeout(() => {
    pendingSaves.delete(projectId);
    writeNow(projectId, project);
  }, 250);
  pendingSaves.set(projectId, { timer, project });
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushSavedChats);
}

function getProject(projectId: string): ProjectChats {
  let project = projects.get(projectId);
  if (!project) {
    project = load(projectId);
    projects.set(projectId, project);
  }
  return project;
}

export function getActiveChatId(projectId: string): string {
  return getProject(projectId).activeId;
}

export function getChat(projectId: string, chatId?: string): ChatState {
  const project = getProject(projectId);
  return project.sessions.find((s) => s.id === (chatId ?? project.activeId))?.state ?? emptyChat();
}

/** Patch one project's chat; a function patch reads the latest state. */
export function updateChat(
  projectId: string,
  patch: Partial<ChatState> | ((s: ChatState) => Partial<ChatState>),
  { persist = true, chatId }: { persist?: boolean; chatId?: string } = {},
): void {
  const project = getProject(projectId);
  const id = chatId ?? project.activeId;
  const index = project.sessions.findIndex((s) => s.id === id);
  if (index < 0) return;
  const prev = project.sessions[index].state;
  const next = { ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) };
  const session = {
    ...project.sessions[index],
    updatedAt: persist ? Date.now() : project.sessions[index].updatedAt,
    state: next,
  };
  const sessions = [...project.sessions];
  sessions[index] = session;
  const updated = { ...project, sessions, summaries: summariesOf(sessions) };
  projects.set(projectId, updated);
  if (persist) save(projectId, updated);
  listeners.get(projectId)?.forEach((fn) => fn());
}

/** Every chat of the project with a turn still unanswered. */
export function unansweredTurns(projectId: string): { chatId: string; turnId: string; mode: ChatMode }[] {
  return getProject(projectId).sessions.flatMap((s) =>
    s.state.turn ? [{ chatId: s.id, turnId: s.state.turn.id, mode: s.state.turn.mode }] : []);
}

export function createChat(projectId: string): string {
  const project = getProject(projectId);
  const now = Date.now();
  const session: ChatSession = {
    id: newId(), createdAt: now, updatedAt: now, state: emptyChat(),
  };
  const sessions = [session, ...project.sessions].slice(0, MAX_CHATS);
  const updated = {
    activeId: session.id,
    sessions,
    summaries: summariesOf(sessions),
  };
  projects.set(projectId, updated);
  save(projectId, updated);
  listeners.get(projectId)?.forEach((fn) => fn());
  return session.id;
}

export function selectChat(projectId: string, chatId: string): void {
  const project = getProject(projectId);
  if (project.activeId === chatId || !project.sessions.some((s) => s.id === chatId)) return;
  const updated = { ...project, activeId: chatId };
  projects.set(projectId, updated);
  save(projectId, updated);
  listeners.get(projectId)?.forEach((fn) => fn());
}

function serverTraceItems(turn: ChatTurnState): TraceItem[] {
  return (turn.trace ?? []).map((i): TraceItem => (
    i.kind === 'step'
      ? { kind: 'step', tool: i.tool ?? '', target: i.target ?? '', evariste: i.evariste }
      : { kind: i.kind, text: i.text ?? '' }
  ));
}

function assistantFromServerTurn(projectId: string, row: ChatTurnState): StoredMessage | null {
  const mode: ChatMode = row.response?.mode ?? 'agent';
  const trace = serverTraceItems(row);
  if (row.status === 'done' && row.response) {
    const resp = row.response;
    const kept = trace.filter((item) => item.kind !== 'status');
    return {
      role: 'assistant',
      content: resp.reply,
      project_id: projectId,
      trace: kept.filter((item, i, all) => !(i === all.length - 1 && item.kind === 'text')),
      changes: resp.changes,
      tokens_saved: resp.tokens_saved,
      seconds_saved: resp.seconds_saved,
      revisions: resp.revisions,
      preview_url: resp.preview_url,
      mode: resp.mode ?? mode,
      stashed: resp.stashed,
      routing: resp.routing,
      checks: resp.checks,
      turn_id: row.id,
      finish_reason: resp.finish_reason,
      interrupted: resp.finish_reason === 'max_tool_rounds',
    };
  }
  if (row.status === 'cancelled' || row.status === 'interrupted' || row.status === 'error') {
    const kept = trace.filter((item) => item.kind !== 'status');
    const last = kept[kept.length - 1];
    const content = last?.kind === 'text' ? last.text : '';
    const keptTrace = last?.kind === 'text' ? kept.slice(0, -1) : kept;
    if (content || keptTrace.length > 0 || row.status === 'cancelled') {
      return {
        role: 'assistant',
        content,
        project_id: projectId,
        trace: keptTrace.length > 0 ? keptTrace : undefined,
        mode,
        turn_id: row.id,
        interrupted: true,
        finish_reason: row.status === 'cancelled' ? 'cancelled' : undefined,
      };
    }
  }
  return null;
}

function isBlankSession(s: ChatSession): boolean {
  return (
    s.state.messages.length === 0
    && !s.state.turn
    && !s.state.busy
    && s.state.queue.length === 0
    && s.state.draft.trim() === ''
  );
}

/**
 * Merge server-persisted chat turns (from ``GET /user/projects/{id}/chat/turns``)
 * into the local project chat store.
 *
 * This makes full conversation history available when signing in from another
 * laptop or clearing browser storage, while keeping localStorage as a fast
 * optimistic cache.
 */
export function hydrateProjectChatsFromTurns(projectId: string, rows: ChatTurnState[]): void {
  if (rows.length === 0) return;

  // Sort oldest -> newest so each conversation reconstructs in exact order.
  const ordered = [...rows].sort((a, b) => {
    const ta = a.created_at || a.updated_at || 0;
    const tb = b.created_at || b.updated_at || 0;
    return ta - tb;
  });

  // Group turns by chat_id; legacy turns without a chat_id share one thread.
  const byChat = new Map<string, ChatTurnState[]>();
  for (const row of ordered) {
    const cid = row.chat_id || 'project-history';
    const list = byChat.get(cid);
    if (list) list.push(row);
    else byChat.set(cid, [row]);
  }

  const project = getProject(projectId);
  const byId = new Map<string, ChatSession>(project.sessions.map((s) => [s.id, s]));
  let changed = false;

  for (const [cid, group] of byChat.entries()) {
    const existing = byId.get(cid);
    const minTs = Math.min(...group.map((r) => (r.created_at || r.updated_at || 0) * 1000)) || Date.now();
    const maxTs = Math.max(...group.map((r) => (r.updated_at || r.created_at || 0) * 1000)) || Date.now();

    if (!existing) {
      const messages: StoredMessage[] = [];
      let branch: string | null = null;
      let turn: { id: string; mode: ChatMode } | null = null;
      let live: TraceItem[] = [];
      let busy = false;
      let error: string | null = null;

      for (const row of group) {
        const mode: ChatMode = row.response?.mode ?? 'agent';
        if (row.question.trim()) {
          messages.push({
            role: 'user',
            content: row.question,
            project_id: projectId,
            mode,
            turn_id: row.id,
          });
        }
        if (row.response?.branch) branch = row.response.branch;
        if (row.status === 'running') {
          turn = { id: row.id, mode };
          busy = true;
          live = serverTraceItems(row);
          error = null;
        } else {
          const reply = assistantFromServerTurn(projectId, row);
          if (reply) messages.push(reply);
          turn = null;
          busy = false;
          live = [];
          error = row.status === 'error' ? (row.error ?? null) : null;
        }
      }

      byId.set(cid, {
        id: cid,
        createdAt: minTs,
        updatedAt: maxTs,
        state: {
          ...emptyChat(),
          messages,
          branch,
          turn,
          busy,
          live,
          error,
        },
      });
      changed = true;
      continue;
    }

    // Merge missing server turns into an existing local session without duplicating.
    const nextMessages = [...existing.state.messages];
    const seenUser = new Set(
      nextMessages.filter((m) => m.role === 'user' && m.turn_id).map((m) => m.turn_id!),
    );
    const seenAssistant = new Set(
      nextMessages.filter((m) => m.role === 'assistant' && m.turn_id).map((m) => m.turn_id!),
    );
    let nextBranch = existing.state.branch;
    let nextTurn = existing.state.turn;
    let nextBusy = existing.state.busy;
    let nextLive = existing.state.live;
    let nextError = existing.state.error;
    let sessionChanged = false;

    for (const row of group) {
      const mode: ChatMode = row.response?.mode ?? 'agent';
      if (row.response?.branch && !nextBranch) {
        nextBranch = row.response.branch;
        sessionChanged = true;
      }

      if (!seenUser.has(row.id) && row.question.trim()) {
        // Guard against legacy local messages saved before turn_id existed.
        const dupIdx = nextMessages.findIndex(
          (m) => m.role === 'user' && !m.turn_id && m.content === row.question,
        );
        if (dupIdx < 0) {
          nextMessages.push({
            role: 'user',
            content: row.question,
            project_id: projectId,
            mode,
            turn_id: row.id,
          });
          seenUser.add(row.id);
          sessionChanged = true;
        }
      }

      if (row.status === 'running') {
        if (!nextTurn || nextTurn.id !== row.id) {
          nextTurn = { id: row.id, mode };
          sessionChanged = true;
        }
        if (!nextBusy) {
          nextBusy = true;
          sessionChanged = true;
        }
        const srvLive = serverTraceItems(row);
        if (srvLive.length > nextLive.length) {
          nextLive = srvLive;
          sessionChanged = true;
        }
      } else {
        if (!seenAssistant.has(row.id)) {
          const reply = assistantFromServerTurn(projectId, row);
          if (reply) {
            nextMessages.push(reply);
            seenAssistant.add(row.id);
            sessionChanged = true;
          }
        }
        if (nextTurn?.id === row.id) {
          nextTurn = null;
          nextBusy = false;
          nextLive = [];
          if (row.status === 'error') nextError = row.error ?? null;
          else if (row.status === 'cancelled') nextError = null;
          sessionChanged = true;
        }
      }
    }

    const nextUpdatedAt = Math.max(existing.updatedAt, maxTs);
    if (sessionChanged || nextUpdatedAt !== existing.updatedAt) {
      byId.set(cid, {
        ...existing,
        updatedAt: nextUpdatedAt,
        state: {
          ...existing.state,
          messages: nextMessages,
          branch: nextBranch,
          turn: nextTurn,
          busy: nextBusy,
          live: nextLive,
          error: nextError,
        },
      });
      changed = true;
    }
  }

  if (!changed) return;

  let sessions = [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS);
  let activeId = project.activeId;
  const activeSession = sessions.find((s) => s.id === activeId);
  const nonEmpty = sessions.filter((s) => !isBlankSession(s));
  // On a fresh laptop, drop the default blank "New chat" placeholder and open the latest synced chat.
  if (activeSession && isBlankSession(activeSession) && nonEmpty.length > 0) {
    sessions = sessions.filter((s) => s.id !== activeId);
    activeId = sessions[0]!.id;
  } else if (!sessions.some((s) => s.id === activeId) && sessions.length > 0) {
    activeId = sessions[0]!.id;
  }

  const updated: ProjectChats = {
    activeId,
    sessions,
    summaries: summariesOf(sessions),
  };
  projects.set(projectId, updated);
  save(projectId, updated);
  listeners.get(projectId)?.forEach((fn) => fn());
}

function subscribe(projectId: string, fn: () => void): () => void {
  const set = listeners.get(projectId) ?? new Set();
  set.add(fn);
  listeners.set(projectId, set);
  return () => { set.delete(fn); };
}

/** The project's chat, re-rendering when it changes. */
export function useChat(projectId: string): ChatState {
  const listen = useCallback((fn: () => void) => subscribe(projectId, fn), [projectId]);
  return useSyncExternalStore(listen, () => getChat(projectId));
}

/** Stable newest-first list for the chat-history menu. */
export function useChatHistory(projectId: string): { activeId: string; chats: ChatSummary[] } {
  const listen = useCallback((fn: () => void) => subscribe(projectId, fn), [projectId]);
  const snapshot = useSyncExternalStore(listen, () => getProject(projectId));
  return { activeId: snapshot.activeId, chats: snapshot.summaries };
}



