/**
 * ``<ChatPane />`` — persistent right-rail Évariste chat.
 *
 * This replaces the previous ``<ChatDrawer />`` overlay. Rationale
 * from the user: *"The ask should not be hidden top right. Should
 * be somewhere easy to find, like split, like Replit. It's
 * crucial."* So the chat gets its own flex column in ``AppShell``
 * — never fully hidden, resizable, collapsible to a thin rail
 * (the rail is still a hit target, so one click re-expands).
 *
 * The split model mirrors Replit's AI pane and Cursor's own
 * right-rail chat: three columns = ``<Sidebar> | <Outlet> |
 * <ChatPane>``. ``flex-shrink-0`` on the pane means content
 * never overflows under it; a drag-handle on the left edge lets
 * the user tune the width live.
 *
 * Width persistence
 * -----------------
 * The pane width + collapsed state live in localStorage so a
 * reload keeps the user's layout. Both are capped so a careless
 * drag can't eat the whole viewport: ``MIN_WIDTH=320``,
 * ``MAX_WIDTH=640``.
 *
 * ⌘K behaviour
 * ------------
 * Still works. On an expanded pane it focuses the composer. On a
 * collapsed pane it re-expands AND focuses. ``Esc`` collapses
 * the pane (doesn't close an app surface — the pane is never
 * closed in the drawer sense).
 *
 * Agent-shaped messages
 * ---------------------
 * Each turn carries optional ``branch`` + ``changes`` from the
 * checkout the ask endpoint edited. While that turn runs, the
 * activity socket names the file the machine is in.
 *
 * React notes (for anyone new to the file)
 * ----------------------------------------
 * * The pane only mounts on a project page; ``AppShell`` passes
 *   that project's id as a prop.
 * * ``useEffect(() => { ... }, [])`` with an empty dep array runs
 *   once at mount. We use that to attach ⌘K / Esc listeners.
 * * The drag handle attaches ``mousemove`` to ``document`` only
 *   while dragging, so there is zero cost outside of a drag.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUp,
  CornerDownLeft,
  History,
  Keyboard,
  ListPlus,
  Loader2,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Square,
  X,
} from 'lucide-react';

import {
  useApi,
  type AskMessage,
} from '../api/client';
import type { AskResponse, ChatMode, ChatTurnState, WorkspaceRepoState } from '../api/types';
import { useCoreHost } from '../ports';
import {
  AttachButton,
  AttachmentChips,
  MAX_ATTACHMENTS,
  attachmentKey,
  toWire,
  useUploader,
  type Joined,
} from '../features/chat/Attachments';
import { BranchChip, type BranchChoice } from '../features/chat/BranchPicker';
import { onChatAsk, onChatOpen, type ChatAsk } from '../features/chat/askBus';
import { BranchCheckModal, branchCheckOff, branchWarning, type BranchWarning } from '../features/chat/BranchCheck';
import { reloadGit, useGit } from '../features/project/useGit';
import { ModePicker, editsFiles, loadMode, saveMode } from '../features/chat/modes';
import {
  PROVIDER_LABELS,
  CURSOR_MODELS,
  CURSOR_PREFIX,
  cursorModelId,
  setCursorModels as setCursorModelList,
  setHostedModels,
  defaultModelFor,
  HOSTED_PROVIDERS,
  connectedProviders,
  loadGenSettings,
  paramsFor,
  saveGenSettings,
  type GenSettings,
  getProviderKey,
  initialModelId,
  providerForModel,
  rememberModel,
} from '../features/llm/catalog';
import { useProjectActivity, type ChatEvent } from '../features/project/useProjectActivity';
import { PendingDbApprovals } from '../features/project/DbApprovals';
import {
  createChat, getActiveChatId, getChat, hydrateProjectChatsFromTurns, saveDraft, selectChat,
  unansweredTurns, updateChat, useChat, useChatHistory, type QueuedTurn,
} from '../features/chat/chatStore';
import { useStickToBottom, type TraceItem } from '../features/chat/Trace';
import {
  ComposerBox,
  GenControls,
  ModelPicker,
  type ComposerHandle,
} from '../features/chat/ChatComposer';
import { ChatTranscript } from '../features/chat/ChatMessages';
import {
  answerOf,
  newTurnId,
  partialAnswerOf,
  sleep,
  textSize,
  traceOf,
  type FileChange,
  type UIMessage,
} from '../features/chat/turnHelpers';

export type { FileChange };

// Cache slow model discovery (/user/billing/cursor-models averaged 3.9s p75 in Sentry)
// for 5 minutes per browser session so navigating between projects stays instant.
const MODEL_CATALOG_TTL_MS = 5 * 60 * 1000;
type ModelCatalogSnap = {
  at: number;
  cursorModels: boolean;
  hosted: boolean;
  cursorListSize: number;
  hostedListSize: number;
};
let _modelCatalogCache: ModelCatalogSnap | null = null;
let _modelCatalogInFlight: Promise<ModelCatalogSnap> | null = null;

// Turns this tab is already waiting on, so two effects never follow one twice.
const following = new Set<string>();
// Turns the user explicitly stopped from this tab, so an in-flight ``send()``
// rejection never rolls back the transcript or flashes an error banner.
const userStopped = new Set<string>();

// ────────────────────────────────────────────────────────────────────
// Pane state + driver hook
// ────────────────────────────────────────────────────────────────────
// Width + collapsed state live in localStorage so the layout
// survives reloads. The hook also owns the global ⌘K / Esc
// listeners — the pane itself is a dumb renderer that reads what
// the hook returns, so AppShell can mount everything in a single
// top-level call (nested listeners race on Safari).

const _WIDTH_STORAGE = 'evariste.chat.pane.width';
const _COLLAPSED_STORAGE = 'evariste.chat.pane.collapsed';
export const CHAT_PANE_MIN_WIDTH = 320;
export const CHAT_PANE_MAX_WIDTH = 640;
export const CHAT_PANE_RAIL_WIDTH = 36;
const _DEFAULT_WIDTH = 420;

/** State for the persistent chat pane.
 *
 *  Returns ``{width, collapsed, toggle, expand, collapse,
 *  focusComposerRequested}`` + registers ⌘K + Esc listeners.
 *  ``focusComposerRequested`` is a counter that increments every
 *  time ⌘K is pressed — the pane watches it and refocuses its
 *  composer when the counter changes, which gives us
 *  "⌘K-focuses-even-when-already-open" behaviour without extra
 *  wiring.
 */
export function useChatPane() {
  const [width, setWidthRaw] = useState<number>(() => {
    const stored = localStorage.getItem(_WIDTH_STORAGE);
    const parsed = stored ? Number(stored) : NaN;
    return Number.isFinite(parsed) ? _clampWidth(parsed) : _DEFAULT_WIDTH;
  });
  const [collapsed, setCollapsedRaw] = useState<boolean>(
    () => localStorage.getItem(_COLLAPSED_STORAGE) === '1',
  );
  const [focusComposerRequested, setFocusTick] = useState(0);

  const setWidth = useCallback((px: number) => {
    const clamped = _clampWidth(px);
    setWidthRaw(clamped);
    localStorage.setItem(_WIDTH_STORAGE, String(clamped));
  }, []);

  const setCollapsed = useCallback((v: boolean) => {
    setCollapsedRaw(v);
    localStorage.setItem(_COLLAPSED_STORAGE, v ? '1' : '0');
  }, []);

  const expand = useCallback(() => {
    setCollapsed(false);
    setFocusTick((t) => t + 1);
  }, [setCollapsed]);

  const collapse = useCallback(() => setCollapsed(true), [setCollapsed]);
  const toggle = useCallback(() => {
    setCollapsedRaw((v) => {
      const next = !v;
      localStorage.setItem(_COLLAPSED_STORAGE, next ? '1' : '0');
      return next;
    });
    setFocusTick((t) => t + 1);
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const isAccel = e.metaKey || e.ctrlKey;
      // ⌘K / Ctrl-K: expand (if collapsed) + focus composer.
      // Never COLLAPSES — the pane is a persistent surface so the
      // only "away" affordance is Esc (which drops focus / collapses
      // if already focused).
      if (isAccel && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCollapsedRaw(false);
        localStorage.setItem(_COLLAPSED_STORAGE, '0');
        setFocusTick((t) => t + 1);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return {
    width,
    collapsed,
    setWidth,
    toggle,
    expand,
    collapse,
    focusComposerRequested,
  };
}

function _clampWidth(px: number): number {
  if (px < CHAT_PANE_MIN_WIDTH) return CHAT_PANE_MIN_WIDTH;
  if (px > CHAT_PANE_MAX_WIDTH) return CHAT_PANE_MAX_WIDTH;
  return Math.round(px);
}

type ChatPaneProps = {
  /** The project page the pane sits on; the chat only exists there. */
  projectId: string;
  width: number;
  collapsed: boolean;
  onCollapse: () => void;
  onExpand: () => void;
  onSetWidth: (px: number) => void;
  focusComposerRequested: number;
};

// ────────────────────────────────────────────────────────────────────
// Main component
// ────────────────────────────────────────────────────────────────────

export function ChatPane({
  projectId,
  width,
  collapsed,
  onCollapse,
  onExpand,
  onSetWidth,
  focusComposerRequested,
}: ChatPaneProps) {
  const api = useApi();
  const { isLocalMode } = useCoreHost();

  // ── Model picker state ─────────────────────────────────────────
  // Only the picked model lives in component state now. The paired
  // BYOK key is read on-demand from localStorage (set via the
  // Integrations page) — we don't mirror it into React state
  // because:
  //   * the key is a secret; keeping it off the render tree
  //     reduces the surface where it can leak into a devtools
  //     snapshot or a crash report;
  //   * cross-tab edits in Integrations should surface here
  //     without needing a ``storage`` event listener — the next
  //     send() call reads fresh.
  //
  // ``useState(() => ...)`` is lazy initialisation: the function
  // runs ONCE on mount, so the sync ``localStorage.getItem`` cost
  // doesn't repeat per render.
  const [model, setModel] = useState<string>(() => initialModelId());
  useEffect(() => { rememberModel(model); }, [model]);

  // Which providers currently have a key.  We re-read on every
  // model change AND whenever a storage event fires (another tab
  // / the Integrations page in a split window edits a key).
  // ``useState`` seeded lazily, kept in sync via effect.
  const [connected, setConnected] = useState<string[]>(
    () => connectedProviders(),
  );
  useEffect(() => {
    // ``storage`` events only fire on OTHER tabs, not the current
    // one.  Within the same tab, the Integrations page lives on
    // a different route and the ChatPane re-mounts on route
    // changes anyway — the initial state covers that path.
    const onStorage = (e: StorageEvent) => {
      if (e.key && e.key.startsWith('evariste.llm.')) {
        setConnected(connectedProviders());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Cursor models: owner accounts on a server holding CURSOR_API_KEY.
  const [cursorModels, setCursorModels] = useState(() => _modelCatalogCache?.cursorModels ?? false);
  // Évariste's models can run now: the server has its key and the account
  // has credit left. ``null`` until the billing status lands.
  const [hosted, setHosted] = useState<boolean | null>(() => _modelCatalogCache?.hosted ?? null);
  // The account's model lists live in the catalog module (defaults until they land);
  // these counts only re-render the picker when one arrives.
  const [cursorListSize, setCursorListSize] = useState(() => _modelCatalogCache?.cursorListSize ?? 0);
  const [hostedListSize, setHostedListSize] = useState(() => _modelCatalogCache?.hostedListSize ?? 0);
  useEffect(() => {
    const fresh = _modelCatalogCache && (Date.now() - _modelCatalogCache.at) < MODEL_CATALOG_TTL_MS;
    if (fresh && _modelCatalogCache) {
      setCursorModels(_modelCatalogCache.cursorModels);
      setHosted(_modelCatalogCache.hosted);
      setCursorListSize(_modelCatalogCache.cursorListSize);
      setHostedListSize(_modelCatalogCache.hostedListSize);
      return;
    }
    let cancelled = false;
    const inflight: Promise<ModelCatalogSnap> = _modelCatalogInFlight ?? (
      _modelCatalogInFlight = (async (): Promise<ModelCatalogSnap> => {
        let cursorOn = false;
        let hostedOn = false;
        let cursorCount = 0;
        let hostedCount = 0;
        const [statusRes, hostedRes] = await Promise.allSettled([
          isLocalMode ? Promise.resolve(null) : api.getBillingStatus(),
          api.listHostedModels(),
        ]);
        if (hostedRes.status === 'fulfilled') {
          setHostedModels(hostedRes.value);
          hostedCount = hostedRes.value.length;
        }
        if (statusRes.status === 'fulfilled' && statusRes.value) {
          cursorOn = statusRes.value.cursor_models;
          hostedOn = statusRes.value.hosted_models;
          if (cursorOn) {
            try {
              const list = await api.listCursorModels();
              setCursorModelList(list);
              cursorCount = list.length;
            } catch { /* keep default catalog */ }
          }
        }
        const snap: ModelCatalogSnap = {
          at: Date.now(),
          cursorModels: cursorOn,
          hosted: hostedOn,
          cursorListSize: cursorCount,
          hostedListSize: hostedCount,
        };
        _modelCatalogCache = snap;
        return snap;
      })().finally(() => {
        _modelCatalogInFlight = null;
      })
    );
    void inflight.then((snap) => {
      if (cancelled) return;
      setCursorModels(snap.cursorModels);
      setHosted(snap.hosted);
      setCursorListSize(snap.cursorListSize);
      setHostedListSize(snap.hostedListSize);
    });
    return () => { cancelled = true; };
  }, [api, isLocalMode]);

  // A picked model with no way to run moves to one that has. A model on
  // the user's own key, or one of Évariste's, stays. Otherwise: with Cursor,
  // the same model on Cursor when Cursor lists it (else Cursor's first);
  // without, Évariste's first model. Waits for the billing status, and is
  // re-checked once the Cursor list lands.
  useEffect(() => {
    if (hosted === null) return;
    setModel((current) => {
      const p = providerForModel(current);
      if (!p || p === 'cursor' || getProviderKey(p)) return current;
      if (p === 'openrouter' && (hosted || !cursorModels)) return current;
      if (!cursorModels) return defaultModelFor('openrouter').id;
      const same = CURSOR_PREFIX + current;
      return CURSOR_MODELS.some((m) => m.id === same) ? same : CURSOR_MODELS[0].id;
    });
  }, [hosted, cursorModels, cursorListSize]);

  // ``provider`` is derived from the picked model via the catalog
  // reverse lookup; falls back to 'openai' if the stored model id
  // isn't in the catalog any more (user downgraded the frontend,
  // etc.) so send() can still name something.
  const provider = useMemo(
    () => providerForModel(model) ?? 'openai',
    [model],
  );

  // ── Generation settings ─────────────────────────────────────────
  // Reasoning, output length and temperature, saved across sessions.
  // ``paramsFor`` drops what the picked model does not accept.
  const [gen, setGen] = useState<GenSettings>(() => loadGenSettings());
  useEffect(() => { saveGenSettings(gen); }, [gen]);

  // ── Conversation state ──────────────────────────────────────────
  // One conversation is one change on its own branch. The first reply
  // names the branch; later turns send it back. It lives in the
  // per-project chat store, not here: leaving the page keeps the
  // transcript, the queue and a running turn, whose reply still lands.
  const chat = useChat(projectId);
  const history = useChatHistory(projectId);
  const { messages, branch, choice, queue, busy, live, error } = chat;
  const [historyOpen, setHistoryOpen] = useState(false);
  const setError = useCallback((e: string | null) => updateChat(projectId, { error: e }, { persist: false }),
    [projectId]);

  // ── Live turn ───────────────────────────────────────────────────
  // While a turn runs, the server streams thinking, answer text and
  // each tool call over the project socket. Chunks are joined into
  // ``pending`` and written to the store once per animation frame, so
  // a fast stream costs one render per frame instead of one per chunk.
  const pending = useRef<TraceItem[] | null>(null);
  const frame = useRef(0);
  // The project on screen now; a turn started on another one must not
  // put its failed text back into this composer.
  const shownProject = useRef(projectId);
  shownProject.current = projectId;
  const onChat = useCallback((ev: ChatEvent) => {
    if (!getChat(projectId).busy) return;
    const items = pending.current ?? getChat(projectId).live;
    const last = items[items.length - 1];
    if (ev.kind === 'step') {
      pending.current = [...items, { kind: 'step', tool: ev.tool, target: ev.target, evariste: ev.evariste }];
    } else if (ev.kind === 'status') {
      // The newest status replaces the one before: it says what happens now.
      const kept = last?.kind === 'status' ? items.slice(0, -1) : items;
      pending.current = [...kept, { kind: 'status', text: ev.text }];
    } else if (last && last.kind === ev.kind) {
      // Same kind as the previous chunk: extend it instead of adding a row.
      pending.current = [...items.slice(0, -1), { kind: ev.kind, text: last.text + ev.text }];
    } else {
      pending.current = [...items, { kind: ev.kind, text: ev.text }];
    }
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const next = pending.current;
      pending.current = null;
      // Never write to localStorage inside requestAnimationFrame: serializing
      // 20 chats on every frame blocks the main thread and makes streaming stutter.
      if (next && getChat(projectId).busy) updateChat(projectId, { live: next }, { persist: false });
    });
  }, [projectId]);
  useEffect(() => {
    const flushLive = () => {
      const cur = getChat(projectId);
      if (cur.busy && cur.turn) updateChat(projectId, { live: cur.live }, { persist: true });
    };
    window.addEventListener('beforeunload', flushLive);
    return () => {
      window.removeEventListener('beforeunload', flushLive);
      if (frame.current) cancelAnimationFrame(frame.current);
    };
  }, [projectId]);

  // Same socket the graph holds. Two subscribers, two queues, so
  // the chat line and the canvas glow stay in step.
  const { focus } = useProjectActivity(projectId, onChat);

  /** Read a sent turn back from the server until it ends; ``null`` when the
   *  server never saw it. While it runs, the saved trace fills the live view
   *  (the socket's stream wins when it is ahead). */
  const follow = useCallback(async (pid: string, cid: string, turnId: string): Promise<ChatTurnState | null> => {
    for (let tries = 0; tries < 2400; tries++) {
      let row: ChatTurnState;
      try {
        row = await api.getChatTurn(pid, turnId);
      } catch (e) {
        if (e instanceof Error && e.message.startsWith('API 404')) {
          if (tries < 3) {
            await sleep(1000);
            continue;
          }
          return null;
        }
        await sleep(3000);
        continue;
      }
      if (row.status !== 'running') return row;
      const saved = traceOf(row);
      updateChat(pid, (s) => (
        textSize(saved) > textSize(s.live) || saved.length > s.live.length
          ? { busy: true, live: saved }
          : { busy: true }
      ), { persist: true, chatId: cid });
      await sleep(1500);
    }
    return null;
  }, [api]);

  const attachTurn = useCallback((pid: string, chatId: string, turnId: string, turnMode: ChatMode, question?: string) => {
    if (following.has(turnId)) return;
    following.add(turnId);
    updateChat(pid, (s) => {
      const hasTurnMsg = s.messages.some((m) => m.turn_id === turnId)
        || (question && s.messages[s.messages.length - 1]?.role === 'user' && s.messages[s.messages.length - 1]?.content === question);
      const nextMsgs = !hasTurnMsg && question
        ? [...s.messages, { role: 'user' as const, content: question, project_id: pid, mode: turnMode, turn_id: turnId }]
        : s.messages;
      return {
        messages: nextMsgs,
        turn: s.turn ?? { id: turnId, mode: turnMode },
        busy: true,
        live: s.live,
      };
    }, { persist: true, chatId });
    void follow(pid, chatId, turnId).then((row) => {
      const resp = row?.status === 'done' ? row.response : null;
      if (row && resp) {
        reloadGit(pid);
        updateChat(pid, (s) => {
          const already = s.messages.some((m) => m.role === 'assistant' && m.turn_id === turnId && !m.interrupted);
          return {
            ...(resp.branch ? { branch: resp.branch } : {}),
            messages: already ? s.messages : [...s.messages, answerOf(resp, traceOf(row), pid, turnMode, turnId)],
            turn: null,
          };
        }, { chatId });
      } else {
        const wasCancelled = row?.status === 'cancelled' || userStopped.has(turnId);
        const traced = row ? traceOf(row) : [];
        updateChat(pid, (s) => {
          const source = textSize(traced) >= textSize(s.live) ? traced : s.live;
          const partial = partialAnswerOf(
            source, pid, turnMode, turnId, wasCancelled ? 'cancelled' : undefined,
          );
          const already = s.messages.some((m) => m.role === 'assistant' && m.turn_id === turnId);
          return {
            messages: partial && !already ? [...s.messages, partial] : s.messages,
            turn: null,
            error: wasCancelled ? null : (row?.error ?? null),
          };
        }, { chatId });
      }
    }).finally(() => {
      following.delete(turnId);
      userStopped.delete(turnId);
      updateChat(pid, { busy: false, live: [] }, { persist: true, chatId });
    });
  }, [follow]);

  // Hydrate full conversation history from the server so signing in from
  // another laptop immediately shows every project chat and resumes any
  // turn still running on the backend.
  const [syncingChats, setSyncingChats] = useState(false);
  useEffect(() => {
    for (const { chatId, turnId, mode: turnMode } of unansweredTurns(projectId)) {
      if (getChat(projectId, chatId).busy && following.has(turnId)) continue;
      attachTurn(projectId, chatId, turnId, turnMode);
    }
    let cancelled = false;
    setSyncingChats(true);
    void api.listChatTurns(projectId).then((rows) => {
      if (cancelled) return;
      hydrateProjectChatsFromTurns(projectId, rows);
      const activeCid = getActiveChatId(projectId);
      for (const row of rows) {
        if (row.status !== 'running') continue;
        const cid = row.chat_id || activeCid;
        const st = getChat(projectId, cid);
        attachTurn(projectId, cid, row.id, st.turn?.mode ?? 'agent', row.question);
      }
    }).catch(() => {}).finally(() => {
      if (!cancelled) setSyncingChats(false);
    });
    return () => { cancelled = true; };
  }, [projectId, attachTurn, api]);

  const [mode, setMode] = useState<ChatMode>(() => loadMode());
  useEffect(() => { saveMode(mode); }, [mode]);
  // Files joined to the next turn; a file already joined is not added twice.
  const [attachments, setAttachments] = useState<Joined[]>([]);
  const addAttachments = useCallback((items: Joined[]) => {
    setAttachments((prev) => {
      const seen = new Set(prev.map(attachmentKey));
      return [...prev, ...items.filter((a) => !seen.has(attachmentKey(a)))].slice(0, MAX_ATTACHMENTS);
    });
  }, []);
  const [dragOver, setDragOver] = useState(false);
  // Composer text lives inside <ComposerBox> so typing never re-renders the
  // transcript or triggers ReactMarkdown re-parsing on existing messages.
  const composerRef = useRef<ComposerHandle | null>(null);
  // Pick the cheap or the smart model from the change map's local score.
  // On unless turned off; the old key stored '0' for everyone while off was the default.
  const [autoModel, setAutoModel] = useState(() => localStorage.getItem('evariste.chat.auto_model.v2') !== '0');
  useEffect(() => { localStorage.setItem('evariste.chat.auto_model.v2', autoModel ? '1' : '0'); }, [autoModel]);
  // Files from the computer (picked, dropped or pasted) are uploaded first.
  const { upload, pending: uploading } = useUploader(projectId);
  const addFiles = useCallback(async (files: File[]) => {
    const { ok, refused } = await upload(files);
    addAttachments(ok);
    if (refused.length) setError(refused.join('; '));
  }, [upload, addAttachments, setError]);
  const newChat = useCallback(() => {
    createChat(projectId);
    composerRef.current?.setText('');
    setAttachments([]);
    setHistoryOpen(false);
  }, [projectId]);

  // Which branch each repo's checkout is on, shown under the header.
  const [repos, setRepos] = useState<WorkspaceRepoState[]>([]);
  // Permanent Live base ``/p/{hash}/`` — rewrites legacy chat preview links
  // that 401 when opened in a new tab (no Clerk Authorization header).
  const [liveBase, setLiveBase] = useState<string | null>(null);
  const refreshRepos = useCallback(async () => {
    try {
      const ws = await api.getWorkspace(projectId);
      setRepos(ws.repos);
      setLiveBase(
        ws.preview_hash ? `/p/${ws.preview_hash}/`
          : (ws.preview_url?.startsWith('/p/') ? ws.preview_url : null),
      );
    } catch {
      setRepos([]);
      setLiveBase(null);
    }
  }, [api, projectId]);
  // Where the graph and Live stand, for the check before a turn.
  const git = useGit(projectId);
  // Again whenever a branch moves, from here or from the Git tab.
  useEffect(() => { void refreshRepos(); }, [refreshRepos, git.state]);
  const { switchTo, show: showView } = git;

  /** Move the chat to ``c``. Picked branches are checked out now, with Live
   *  and the graph when ``views``; a new branch is cut on the next turn
   *  that edits, and Live and the graph then follow the chat. */
  const changeBranch = useCallback(async (c: BranchChoice, views: boolean) => {
    const keep = c.kind === 'new' && !c.name;
    updateChat(projectId, keep ? { choice: c } : { choice: c, branch: null });
    const repos = git.state?.repos ?? [];
    if (c.kind === 'pick') {
      for (const r of repos) {
        const b = c.branches[r.repo];
        const pinned = r.graph_pin || r.live_pin;
        if (!b || (b === r.current && (!views || !pinned))) continue;
        await switchTo(b, r.repo, { views: views ? ['chat', 'graph', 'live'] : ['chat'], moveChat: false });
      }
    } else if (views) {
      for (const r of repos) {
        if (r.graph_pin) await showView('graph', null, r.repo);
        if (r.live_pin) await showView('live', null, r.repo);
      }
    }
  }, [projectId, git.state, switchTo, showView]);
  // A turn waiting on the branch check's answer.
  const [held, setHeld] = useState<
    { text: string; mode: ChatMode; files: Joined[]; warning: BranchWarning } | null>(null);
  // The queued row open for rewrite. ``id`` is the queue item; ``text`` is
  // the draft. A new object on each keystroke is fine: this is local state,
  // not the store, so the saved queue stays put until Save.
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  // ``focusComposerRequested`` is a tick the parent increments
  // whenever ⌘K is pressed. Watching it (not ``collapsed``)
  // means ⌘K focuses the composer even when the pane is already
  // expanded — the whole point of a persistent-pane shortcut.
  useEffect(() => {
    if (collapsed) return;
    queueMicrotask(() => composerRef.current?.focus());
  }, [focusComposerRequested, collapsed]);

  // ── Resize handle ───────────────────────────────────────────────
  // ``mousemove`` is attached to ``document`` ONLY during a drag
  // so there is zero cost outside of one. The parent owns the
  // width state; we just report new values via ``onSetWidth``.
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      // Pane is docked right, so the new width is "viewport minus
      // mouse-x". Clamping lives inside ``setWidth``.
      onSetWidth(window.innerWidth - e.clientX);
    };
    const onUp = () => setDragging(false);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    // ``cursor: ew-resize`` on the body so the cursor doesn't
    // flicker to the default while over textareas during the drag.
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [dragging, onSetWidth]);

  // Follow the transcript as it grows, unless the reader scrolled up.
  const contentRef = useRef<HTMLDivElement | null>(null);
  useStickToBottom(scrollRef, contentRef, !collapsed);

  // ── Queue ───────────────────────────────────────────────────────
  // Messages written while a turn runs wait here and go one by one,
  // each with the mode and files it was written with. An error pauses
  // the queue instead of sending the rest into the same failure.
  // ``editing`` holds the row being rewritten. The drain skips the head
  // while that row is open, so the sent text is the saved one.
  const saveEdit = () => {
    if (!editing) return;
    const text = editing.text.trim();
    const id = editing.id;
    setEditing(null);
    // ``map`` copies the queue and replaces one row's text. An empty
    // save drops the row: ``filter`` keeps every item whose id differs.
    updateChat(projectId, (s) => ({
      queue: text
        ? s.queue.map((x) => (x.id === id ? { ...x, text } : x))
        : s.queue.filter((x) => x.id !== id),
    }));
  };
  const submit = (rawText: string, toTop = false): boolean => {
    const t = rawText.trim();
    if (!t) return false;
    if (!busy) {
      void send(t);
      return true;
    }
    const item: QueuedTurn = { id: Date.now(), text: t, mode, attachments };
    updateChat(projectId, (s) => ({
      queue: toTop ? [item, ...s.queue] : [...s.queue, item],
    }));
    composerRef.current?.setText('');
    setAttachments([]);
    return true;
  };

  /** Move a queued message up one slot, or straight to the top (`queue[0]`) so it sends next. */
  const moveQueueUp = (id: number, toTop = false) => {
    updateChat(projectId, (s) => {
      const idx = s.queue.findIndex((x) => x.id === id);
      if (idx <= 0) return {};
      const next = [...s.queue];
      const [picked] = next.splice(idx, 1);
      next.splice(toTop ? 0 : idx - 1, 0, picked);
      return { queue: next };
    });
  };

  // Manual stop pauses automatic draining of queued messages until the user
  // clicks "Send now" or starts another turn.
  const [stoppingChatId, setStoppingChatId] = useState<string | null>(null);
  const suppressAutoDrain = useRef(false);

  /** Cancel a running turn on the server and preserve whatever streamed so far. */
  const stopTurn = useCallback(async (
    targetChatId?: string,
    { pauseQueue = true }: { pauseQueue?: boolean } = {},
  ) => {
    const cid = targetChatId ?? getActiveChatId(projectId);
    const st = getChat(projectId, cid);
    const turnId = st.turn?.id;
    const turnMode = st.turn?.mode ?? 'agent';
    if (!turnId && !st.busy) return;
    if (pauseQueue) suppressAutoDrain.current = true;
    setStoppingChatId(cid);
    if (turnId) userStopped.add(turnId);
    let serverRow: ChatTurnState | null = null;
    try {
      if (turnId) {
        serverRow = await api.cancelChatTurn(projectId, turnId);
      }
    } catch {
      // Even if the network request fails, unlock the local UI cleanly.
    } finally {
      const streamed = cid === getActiveChatId(projectId)
        ? (pending.current ?? getChat(projectId, cid).live)
        : getChat(projectId, cid).live;
      const traced = serverRow ? traceOf(serverRow) : [];
      const source = textSize(traced) >= textSize(streamed) ? traced : streamed;
      const partial = turnId ? partialAnswerOf(source, projectId, turnMode, turnId, 'cancelled') : null;
      if (cid === getActiveChatId(projectId)) pending.current = null;
      if (turnId) following.delete(turnId);
      updateChat(projectId, (s) => {
        const already = turnId
          ? s.messages.some((m) => m.role === 'assistant' && m.turn_id === turnId)
          : false;
        return {
          messages: partial && !already ? [...s.messages, partial] : s.messages,
          busy: false,
          turn: null,
          live: [],
          error: null,
        };
      }, { persist: true, chatId: cid });
      setStoppingChatId((cur) => (cur === cid ? null : cur));
    }
  }, [api, projectId]);

  /** Send a waiting/queued job immediately: if another turn is currently working,
   *  stop it cleanly first and dispatch this queued turn right away. */
  const sendQueuedNow = async (q: QueuedTurn) => {
    if (editing?.id === q.id) setEditing(null);
    const cid = getActiveChatId(projectId);
    const current = getChat(projectId, cid);
    // Remove from queue first so the UI reflects the immediate dispatch.
    updateChat(projectId, (s) => ({
      queue: s.queue.filter((x) => x.id !== q.id),
      error: null,
    }), { chatId: cid });
    if (current.busy || current.turn) {
      await stopTurn(cid, { pauseQueue: true });
    }
    suppressAutoDrain.current = false;
    void send(q.text, q.mode, q.attachments, true, cid);
  };
  // Reload restores the queue and forces ``busy`` false. Sending on that
  // first idle paint put the queued text into the transcript. ``armed``
  // flips only when a turn ends here, or the user hits Resume. A ref
  // keeps that across renders without drawing the pane again.
  const wasBusy = useRef(false);
  const wasError = useRef<string | null>(null);
  const armed = useRef(false);
  const queueProject = useRef(projectId);
  useEffect(() => {
    if (queueProject.current !== projectId) {
      queueProject.current = projectId;
      wasBusy.current = busy;
      wasError.current = error;
      armed.current = false;
      suppressAutoDrain.current = false;
      return;
    }
    if (wasBusy.current && !busy) {
      if (suppressAutoDrain.current) {
        suppressAutoDrain.current = false;
      } else {
        armed.current = true;
      }
    }
    if (wasError.current && !error) armed.current = true;
    wasBusy.current = busy;
    wasError.current = error;
    if (!armed.current || busy || error || queue.length === 0) return;
    // ``?.`` reads ``id`` only when ``editing`` is set. Matching the head
    // means the user is still rewriting the message that would send next.
    if (editing?.id === queue[0].id) return;
    armed.current = false;
    const [next, ...rest] = queue;
    updateChat(projectId, { queue: rest });
    void send(next.text, next.mode, next.attachments);
  }, [busy, error, queue, send, projectId, editing]);

  // Asked from elsewhere on the page (Findings "Investigate" / "Fix"). The ref
  // holds this render's ``send`` and ``busy``, so the listener, added once,
  // never calls a stale one.
  const askRef = useRef<(a: ChatAsk) => void>(() => {});
  askRef.current = (a) => {
    if (a.projectId !== projectId) return;
    onExpand();
    setMode(a.mode);
    if (a.newChat || a.chatId) {
      const targetCid = a.chatId ?? createChat(projectId);
      selectChat(projectId, targetCid);
      composerRef.current?.setText('');
      setAttachments([]);
      setHistoryOpen(false);
      let fullBranch: string | undefined;
      if (a.branchName && a.branchName.trim()) {
        const raw = a.branchName.trim().replace(/\s+/g, '-');
        fullBranch = raw.startsWith('evariste/') ? raw : `evariste/${raw}`;
        const suffix = fullBranch.replace(/^evariste\//, '');
        updateChat(
          projectId,
          { branch: fullBranch, choice: { kind: 'new', name: suffix } },
          { chatId: targetCid },
        );
        void switchTo(fullBranch, null, { create: true, views: ['chat'], moveChat: false });
      }
      void send(a.text, a.mode, [], true, targetCid, fullBranch);
      return;
    }
    if (busy) {
      updateChat(projectId, (s) => ({ queue: [...s.queue, { id: Date.now(), text: a.text, mode: a.mode, attachments: [] }] }));
    } else {
      void send(a.text, a.mode, [], true);
    }
  };
  useEffect(() => onChatAsk((a) => askRef.current(a)), []);
  useEffect(() => onChatOpen((o) => {
    if (o.projectId !== projectId) return;
    onExpand();
    selectChat(projectId, o.chatId);
    setHistoryOpen(false);
  }), [projectId, onExpand]);

  /** ``turnMode`` overrides the picked mode for one turn (Build the plan);
   *  ``files`` are the queued turn's own attachments. ``checked``: the
   *  branch check was answered, send without asking again. */
  async function send(
    text: string,
    turnMode: ChatMode = mode,
    files: Joined[] = attachments,
    checked = false,
    chatIdOverride?: string,
    branchOverride?: string,
  ) {
    const t = text.trim();
    if (!t) return;
    if (!checked && !branchCheckOff()) {
      const warning = branchWarning(git.state, choice, branch, editsFiles(turnMode));
      if (warning) {
        setHeld({ text: t, mode: turnMode, files, warning });
        return;
      }
    }
    // Read the paired BYOK key fresh — it may have been added or
    // changed on the Integrations page since the pane mounted.
    // No key on a hosted provider runs on Évariste's key, paid from the
    // account's credits; the server answers 402 when none is left.
    // Cursor runs on the server's key, so the browser holds none.
    const apiKey = provider === 'cursor' ? '' : getProviderKey(provider);
    if (provider !== 'cursor' && !apiKey && !HOSTED_PROVIDERS.includes(provider)) {
      setError(
        `No ${PROVIDER_LABELS[provider]} API key set. ` +
        'Connect one in Integrations.',
      );
      return;
    }
    // Every write below goes to the store under ``pid``, the project
    // and conversation this turn started on, so the reply lands there
    // even if the pane unmounted or moved to another project meanwhile.
    const pid = projectId;
    const cid = chatIdOverride ?? getActiveChatId(pid);
    const targetState = getChat(pid, cid);
    const before = targetState.messages;
    const effectiveChoice = targetState.choice ?? choice;
    const effectiveBranch = branchOverride ?? targetState.branch ?? branch;
    // Named here and saved with the question: a reload reads the turn back by this id.
    const turnId = newTurnId();
    const nextMsgs: UIMessage[] = [
      ...before,
      {
        role: 'user',
        content: t,
        project_id: pid,
        mode: turnMode,
        attachments: files,
        turn_id: turnId,
      },
    ];
    pending.current = null;
    saveDraft(pid, cid, '');
    updateChat(pid, {
      messages: nextMsgs, busy: true, turn: { id: turnId, mode: turnMode }, live: [], error: null, draft: '',
    }, { chatId: cid });
    composerRef.current?.setText('');
    setAttachments([]);

    // Only include turns scoped to the same project in the LLM
    // history — mixing project contexts would just confuse the
    // model. Matches how Cursor-the-product scopes transcripts
    // per workspace.
    const historyMsgs: AskMessage[] = nextMsgs
      .filter((m) => !m.project_id || m.project_id === pid)
      .map((m) => ({ role: m.role, content: m.content }));

    let resp: AskResponse | null = null;
    let savedRow: ChatTurnState | null = null;
    let failure = '';
    try {
      resp = await api.askProject(pid, {
        turn_id: turnId,
        chat_id: cid,
        provider,
        model: provider === 'cursor' ? cursorModelId(model) : model,
        ...(apiKey ? { llm_api_key: apiKey } : {}),
        messages: historyMsgs,
        mode: turnMode,
        auto_model: autoModel,
        // Picked branches go every turn. A new branch is the server's to
        // name; later turns send it back. A read-only first turn reports
        // the current branch, which is not one to send back.
        // A name typed for the new branch is used on the first turn that edits.
        ...(effectiveChoice.kind === 'pick'
          ? { repo_branches: effectiveChoice.branches }
          : effectiveBranch?.startsWith('evariste/') ? { branch: effectiveBranch }
            : effectiveChoice.name && editsFiles(turnMode) ? { branch: `evariste/${effectiveChoice.name}` } : {}),
        ...(files.length ? { attachments: files.map(toWire) } : {}),
        ...paramsFor(model, gen),
      });
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
      // If the user explicitly stopped this turn, skip polling so we never
      // overwrite a replacement turn triggered by "Send now".
      if (!userStopped.has(turnId)) {
        // The request dropped, not necessarily the turn (a proxy timeout, a
        // network blip): the server may still be running it, so wait for it there.
        following.add(turnId);
        savedRow = await follow(pid, cid, turnId);
        following.delete(turnId);
        if (savedRow?.status === 'done' && savedRow.response) resp = savedRow.response;
        else if (savedRow?.error) failure = savedRow.error;
      }
    }
    const wasCancelled = userStopped.has(turnId) || savedRow?.status === 'cancelled';
    try {
      if (resp && !wasCancelled) {
        const answer = resp;
        // The turn may have moved branches or committed: every git view reloads.
        reloadGit(pid);
        const streamed = pending.current ?? getChat(pid, cid).live;
        updateChat(pid, (s) => ({
          ...(answer.branch ? { branch: answer.branch } : {}),
          messages: [...s.messages, answerOf(answer, streamed, pid, turnMode, turnId)],
          turn: s.turn?.id === turnId ? null : s.turn,
        }), { chatId: cid });
      } else if (wasCancelled) {
        // ``stopTurn`` already preserved any partial trace and cleared state;
        // if cancelled from another device, record the stopped marker cleanly.
        const streamed = getChat(pid, cid).turn?.id === turnId
          ? (pending.current ?? getChat(pid, cid).live)
          : [];
        const traced = savedRow ? traceOf(savedRow) : [];
        const source = textSize(traced) >= textSize(streamed) ? traced : streamed;
        const partial = partialAnswerOf(source, pid, turnMode, turnId, 'cancelled');
        updateChat(pid, (s) => {
          const already = s.messages.some((m) => m.role === 'assistant' && m.turn_id === turnId);
          return {
            messages: partial && !already ? [...s.messages, partial] : s.messages,
            error: null,
            ...(s.turn?.id === turnId ? { turn: null, busy: false, live: [] } : {}),
          };
        }, { chatId: cid });
      } else {
        const streamed = pending.current ?? getChat(pid, cid).live;
        const traced = savedRow ? traceOf(savedRow) : [];
        const source = textSize(traced) >= textSize(streamed) ? traced : streamed;
        const partial = partialAnswerOf(source, pid, turnMode, turnId);
        if (partial) {
          // Keep the user question and the mid-answer progress so the user can click Keep going.
          updateChat(pid, (s) => ({
            messages: [...s.messages, partial],
            error: failure,
            turn: s.turn?.id === turnId ? null : s.turn,
          }), { chatId: cid });
        } else {
          // Failed before any progress: roll back the user turn so a retry doesn't double-post it.
          saveDraft(pid, cid, t);
          updateChat(pid, { messages: before, error: failure, draft: t, turn: null }, { chatId: cid });
          if (pid === shownProject.current) {
            composerRef.current?.setText(t);
            setAttachments(files);
          }
        }
      }
    } finally {
      const stillOwns = getChat(pid, cid).turn?.id === turnId || !getChat(pid, cid).turn;
      if (stillOwns) {
        pending.current = null;
        updateChat(pid, (s) => (
          !s.turn || s.turn.id === turnId ? { busy: false, live: [], turn: null } : {}
        ), { persist: true, chatId: cid });
      }
      userStopped.delete(turnId);
      void refreshRepos();
    }
  }

  // ────────────────────────────────────────────────────────────────
  // Render
  // ────────────────────────────────────────────────────────────────
  // Two render modes:
  //   * collapsed — a 36-px vertical rail with a message icon.
  //     Clicking anywhere on the rail re-expands the pane.
  //   * expanded — full chat UI, docked right, resizable via the
  //     drag handle on the left edge.
  // In BOTH modes the component is mounted — so composer draft,
  // scroll position, and conversation history survive collapse.

  const sendRef = useRef(send);
  sendRef.current = send;
  const submitRef = useRef(submit);
  submitRef.current = submit;

  const onPickStarter = useCallback((q: string) => { void sendRef.current(q); }, []);
  const onBuildPlan = useCallback(() => {
    setMode('agent');
    void sendRef.current('Build the plan above.', 'agent');
  }, []);
  const onContinueMsg = useCallback((mMode?: ChatMode) => {
    setError(null);
    void sendRef.current('Continue from where you left off and finish the task.', mMode ?? mode, [], true);
  }, [setError, mode]);
  const onStopActive = useCallback(() => { void stopTurn(history.activeId); }, [stopTurn, history.activeId]);
  const onComposerSubmit = useCallback((text: string, toTop: boolean) => submitRef.current(text, toTop), []);

  const runningChats = useMemo(
    () => history.chats.filter((c) => c.busy),
    [history.chats],
  );

  if (collapsed) {
    return (
      <aside
        role="complementary"
        aria-label="Évariste chat (collapsed)"
        className="
          flex-shrink-0 flex flex-col items-center
          border-l border-brand-border bg-brand-panel/60
          sticky top-0 h-screen
        "
        style={{ width: CHAT_PANE_RAIL_WIDTH }}
      >
        <button
          type="button"
          onClick={onExpand}
          title="Expand chat (⌘K)"
          className="
            w-full h-12 flex items-center justify-center
            border-b border-brand-border text-brand-mute
            hover:text-brand-text hover:bg-brand-panel-raised/50
            transition-colors
          "
        >
          <ChevronLeft size={14} />
        </button>
        <button
          type="button"
          onClick={onExpand}
          title={runningChats.length > 0 ? `${runningChats.length} ongoing background chat(s) — click to view` : 'Open chat (⌘K)'}
          className="
            flex-1 w-full flex flex-col items-center gap-2 pt-4
            text-brand-mute hover:text-brand-violet transition-colors
          "
        >
          <div className="relative">
            <MessageSquare size={14} className={runningChats.length > 0 ? 'text-brand-violet' : ''} />
            {runningChats.length > 0 && (
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-brand-violet animate-pulse" />
            )}
          </div>
          {runningChats.length > 0 && (
            <span className="px-1 py-0.5 rounded bg-brand-violet/20 text-brand-violet text-[9px] font-mono">
              {runningChats.length}
            </span>
          )}
          <span
            className="text-[10px] font-medium tracking-wider"
            style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
          >
            {runningChats.length > 0 ? 'ONGOING CHAT' : 'ASK ÉVARISTE'}
          </span>
        </button>
        <div className="w-full h-9 flex items-center justify-center text-[10px] text-brand-mute border-t border-brand-border font-mono">
          ⌘K
        </div>
      </aside>
    );
  }

  return (
    <aside
      role="complementary"
      aria-label="Évariste chat"
      className="
        relative flex-shrink-0 flex flex-col
        border-l border-brand-border bg-brand-panel
        sticky top-0 h-screen
      "
      style={{ width }}
    >
      {/* ── Resize handle (4px, left edge) ───────────────────── */}
      {/* Drag handle is a 4px-wide hit target. The visible 1px
          line in the border above is the resting state; the hover
          state shows a thin accent-coloured bar so the user
          discovers the drag affordance. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize chat pane"
        onMouseDown={() => setDragging(true)}
        className={[
          'absolute left-0 top-0 bottom-0 w-1 cursor-ew-resize z-10',
          'hover:bg-brand-accent/60 transition-colors',
          dragging ? 'bg-brand-accent' : 'bg-transparent',
        ].join(' ')}
      />
        {/* ── Header ────────────────────────────────────────────── */}
        <div className="relative h-12 flex-shrink-0 px-3 flex items-center gap-2 border-b border-brand-border">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <span className="text-[13px] font-medium tracking-tight">Chat</span>
            {runningChats.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-brand-violet/15 border border-brand-violet/40 text-[11px] text-brand-violet">
                <span className="w-1.5 h-1.5 rounded-full bg-brand-violet animate-pulse" />
                {runningChats.length} ongoing
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setHistoryOpen((open) => !open)}
            title="All conversations"
            className="h-7 px-2 rounded hover:bg-brand-panel-raised inline-flex items-center gap-1 text-[11.5px] text-brand-mute hover:text-brand-text"
          >
            {syncingChats ? <Loader2 size={12} className="animate-spin text-brand-violet" /> : <History size={13} />}
            <span>Chats ({history.chats.length})</span>
          </button>
          <button
            type="button"
            onClick={newChat}
            title="New chat"
            className="w-7 h-7 rounded hover:bg-brand-panel-raised flex items-center justify-center text-brand-mute hover:text-brand-text"
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            onClick={onCollapse}
            title="Collapse pane"
            className="w-7 h-7 rounded hover:bg-brand-panel-raised flex items-center justify-center text-brand-mute hover:text-brand-text"
          >
            <ChevronRight size={14} />
          </button>
          {historyOpen && (
            <div className="absolute z-30 top-11 right-3 w-80 max-h-96 overflow-y-auto rounded-md border border-brand-border bg-brand-panel shadow-elev-3 p-1.5 space-y-1">
              <div className="px-2 py-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-brand-mute">
                <span>Conversations ({history.chats.length})</span>
                <button
                  type="button"
                  onClick={newChat}
                  className="text-brand-accent hover:underline normal-case tracking-normal text-[11.5px]"
                >
                  + New chat
                </button>
              </div>
              {history.chats.map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    selectChat(projectId, item.id);
                    setAttachments([]);
                    setHistoryOpen(false);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      selectChat(projectId, item.id);
                      setAttachments([]);
                      setHistoryOpen(false);
                    }
                  }}
                  className={[
                    'w-full rounded px-2.5 py-2 text-left hover:bg-brand-panel-raised transition-colors cursor-pointer',
                    item.id === history.activeId ? 'bg-brand-panel-raised border border-brand-border/80' : '',
                  ].join(' ')}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {item.busy ? (
                      <span className="w-2 h-2 rounded-full bg-brand-violet animate-pulse shrink-0" title="Running in background" />
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full bg-brand-mute/40 shrink-0" />
                    )}
                    <span className="truncate text-[12px] font-medium text-brand-text flex-1">{item.title}</span>
                    {item.busy && (
                      <button
                        type="button"
                        disabled={stoppingChatId === item.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void stopTurn(item.id);
                        }}
                        title="Stop this running job"
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium border border-brand-danger/40 bg-brand-danger/10 text-brand-danger hover:bg-brand-danger hover:text-white transition-colors shrink-0 disabled:opacity-50"
                      >
                        <Square size={8} fill="currentColor" />
                        {stoppingChatId === item.id ? 'Stopping…' : 'Stop'}
                      </button>
                    )}
                  </div>
                  {item.statusText && (
                    <span className="block mt-0.5 pl-3.5 truncate text-[10.5px] font-mono text-brand-violet">
                      {item.statusText}
                    </span>
                  )}
                  <div className="mt-0.5 pl-3.5 flex items-center gap-1.5 text-[10px] text-brand-mute">
                    {item.branch && (
                      <code className="font-mono text-brand-text/80 truncate max-w-[140px]">{item.branch}</code>
                    )}
                    {item.branch && <span>·</span>}
                    <span>{item.messageCount} {item.messageCount === 1 ? 'msg' : 'msgs'}</span>
                    <span>·</span>
                    <span>{new Date(item.updatedAt).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── Intuitive Chat Switcher & Ongoing Work Strip ──────── */}
        {(history.chats.length > 1 || runningChats.length > 0) && (
          <div className="flex-shrink-0 px-2.5 py-1.5 border-b border-brand-border/70 bg-brand-ink/40 flex items-center gap-1.5 overflow-x-auto">
            {history.chats.slice(0, 6).map((item) => {
              const active = item.id === history.activeId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    selectChat(projectId, item.id);
                    setAttachments([]);
                  }}
                  title={[item.title, item.branch, item.statusText].filter(Boolean).join(' · ')}
                  className={
                    'h-7 px-2.5 rounded-md border text-[11.5px] inline-flex items-center gap-1.5 shrink-0 max-w-[180px] transition-colors ' +
                    (active
                      ? 'border-brand-accent/60 bg-brand-accent/15 text-brand-text'
                      : item.busy
                        ? 'border-brand-violet/40 bg-brand-violet/10 text-brand-violet hover:bg-brand-violet/20'
                        : 'border-brand-border/60 bg-brand-panel text-brand-mute hover:text-brand-text')
                  }
                >
                  {item.busy && (
                    <span className="w-1.5 h-1.5 rounded-full bg-brand-violet animate-pulse shrink-0" />
                  )}
                  <span className="truncate">{item.title}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={newChat}
              title="Start a new chat"
              className="h-7 px-2 rounded-md border border-dashed border-brand-border text-[11.5px] text-brand-mute hover:text-brand-text shrink-0 inline-flex items-center gap-1"
            >
              <Plus size={11} /> New
            </button>
          </div>
        )}

        {/* ── Transcript ────────────────────────────────────────── */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-3">
          <div ref={contentRef} className={messages.length === 0 && !busy ? 'h-full' : 'space-y-4'}>
            <ChatTranscript
              messages={messages}
              busy={busy}
              live={live}
              turnId={chat.turn?.id}
              liveBase={liveBase}
              stopping={stoppingChatId === history.activeId}
              onPickStarter={onPickStarter}
              onBuildPlan={onBuildPlan}
              onContinueMsg={onContinueMsg}
              onStop={onStopActive}
            />
          </div>
        </div>

        {/* ── Live file the checkout is in ─────────────────────── */}
        {busy && focus && focus.type !== 'done' && !focus.who && (
          <div className="flex-shrink-0 flex items-center gap-2 border-t border-brand-accent/30 bg-brand-accent/10 px-3 py-1.5 text-[11px] text-brand-violet min-w-0">
            <span className="w-1.5 h-1.5 rounded-full bg-brand-violet animate-pulse flex-shrink-0" />
            {focus.via === 'evariste' ? (
              <span className="truncate">
                Évariste <span className="font-medium">{focus.tool}</span>
                {focus.node_ids.length > 0 && <> · lighting {focus.node_ids.length} on the map</>}
              </span>
            ) : (
              <span className="truncate font-mono">
                {focus.type === 'edit' ? 'Editing' : 'Reading'} {focus.path}
                {focus.node_ids.length > 0 && <span className="font-sans text-brand-mute"> · {focus.node_ids.length} on the map</span>}
              </span>
            )}
          </div>
        )}

        <div className="flex-shrink-0 px-3 empty:hidden [&>*]:py-1.5">
          <PendingDbApprovals projectId={projectId} />
        </div>

        {/* ── Queued / Waiting jobs ────────────────────────────── */}
        {queue.length > 0 && (
          <div className="flex-shrink-0 border-t border-brand-border bg-brand-ink/40 px-3 py-2 space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px] uppercase tracking-[0.14em] text-brand-mute">
              <span>
                {error ? `Waiting (paused) · ${queue.length}`
                  : editing?.id === queue[0]?.id ? 'Editing next'
                    : `Waiting · ${queue.length}`}
              </span>
              {error && (
                <button type="button" onClick={() => setError(null)} className="normal-case tracking-normal text-brand-violet hover:underline">
                  Resume
                </button>
              )}
            </div>
            {queue.map((q, idx) => (
              <div key={q.id} className="group flex items-center gap-1.5 rounded-md border border-brand-border/60 bg-brand-panel/70 px-2 py-1.5 text-[12px] text-brand-text min-w-0">
                <ListPlus size={12} className="text-brand-violet flex-shrink-0" />
                {editing?.id === q.id ? (
                  <textarea
                    value={editing.text}
                    autoFocus
                    rows={2}
                    aria-label="Edit queued message"
                    onChange={(e) => setEditing({ id: q.id, text: e.target.value })}
                    onKeyDown={(e) => {
                      // Enter saves, Shift+Enter keeps a newline, Escape
                      // drops the draft and leaves the queued text as it was.
                      // ``isComposing``: Enter that confirms an IME word must not save.
                      if (e.key === 'Escape') { e.preventDefault(); setEditing(null); return; }
                      if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      saveEdit();
                    }}
                    className="flex-1 resize-none rounded border border-brand-border bg-transparent px-2 py-1 text-[12px] text-brand-text focus:outline-none focus:border-brand-accent/50"
                  />
                ) : (
                  <button
                    type="button"
                    title="Click to edit this waiting message"
                    onClick={() => setEditing({ id: q.id, text: q.text })}
                    className="truncate flex-1 text-left hover:text-brand-violet"
                  >
                    {idx === 0 && queue.length > 1 && (
                      <span className="mr-1.5 rounded bg-brand-accent/15 px-1 py-0.5 font-mono text-[10px] text-brand-violet">
                        next
                      </span>
                    )}
                    {q.text}
                  </button>
                )}
                {editing?.id === q.id ? (
                  <button
                    type="button"
                    title="Save queued message (Enter)"
                    onClick={saveEdit}
                    className="text-brand-violet hover:text-brand-text shrink-0"
                  >
                    <Check size={12} />
                  </button>
                ) : (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={stoppingChatId === history.activeId}
                      title={busy ? 'Stop current job and send this immediately' : 'Send now'}
                      onClick={() => void sendQueuedNow(q)}
                      className="inline-flex items-center gap-1 h-5 px-2 rounded-full border border-brand-accent/50 bg-brand-accent/15 text-[10.5px] font-medium text-brand-violet hover:bg-brand-violet hover:text-brand-ink transition-colors disabled:opacity-50"
                    >
                      <CornerDownLeft size={10} />
                      <span>Send now</span>
                    </button>
                    {idx > 0 && (
                      <button
                        type="button"
                        title="Move up in queue"
                        onClick={() => moveQueueUp(q.id, false)}
                        className="opacity-0 group-hover:opacity-100 p-0.5 text-brand-mute hover:text-brand-violet transition-opacity"
                      >
                        <ArrowUp size={12} />
                      </button>
                    )}
                    {idx > 1 && (
                      <button
                        type="button"
                        title="Move to top of queue"
                        onClick={() => moveQueueUp(q.id, true)}
                        className="opacity-0 group-hover:opacity-100 p-0.5 text-brand-mute hover:text-brand-violet transition-opacity"
                      >
                        <ChevronsUp size={12} />
                      </button>
                    )}
                    <button
                      type="button"
                      title="Edit this waiting message"
                      onClick={() => setEditing({ id: q.id, text: q.text })}
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-brand-mute hover:text-brand-text transition-opacity"
                    >
                      <Pencil size={11} />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  title="Remove from queue"
                  onClick={() => {
                    if (editing?.id === q.id) setEditing(null);
                    updateChat(projectId, (s) => ({ queue: s.queue.filter((x) => x.id !== q.id) }));
                  }}
                  className="p-0.5 text-brand-mute hover:text-brand-danger shrink-0"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        {focus && focus.type === 'done' && focus.node_ids.length > 0 && (
          <div className="flex-shrink-0 border-t border-brand-accent/30 bg-brand-accent/10 px-3 py-1.5 font-mono text-[11px] text-brand-violet">
            Landed {focus.node_ids.length} {focus.node_ids.length === 1 ? 'node' : 'nodes'}
          </div>
        )}

        {/* ── Error strip ───────────────────────────────────────── */}
        {error && (
          <div className="flex-shrink-0 flex items-center justify-between gap-2 border-t border-brand-danger/30 bg-brand-danger/10 px-3 py-1.5 text-[11px] text-brand-danger">
            <span className="truncate">{error}</span>
            {!busy && messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  void send('Continue from where you left off and finish the task.', mode, [], true);
                }}
                className="flex-shrink-0 inline-flex items-center gap-1 rounded-full bg-brand-accent px-2.5 py-0.5 text-[11px] text-white hover:bg-brand-violet hover:text-brand-ink"
              >
                <Play size={10} /> Keep going
              </button>
            )}
          </div>
        )}

        {/* ── Composer ──────────────────────────────────────────── */}
        {/* Model picker lives at the BOTTOM of the composer (next
            to Send), the same spot Cursor's own chat puts it.  The
            user picks a model inline rather than diving into a
            settings panel; the paired API key lives in the
            Integrations page. */}
        <div className="flex-shrink-0 p-2">
          {/* Dropping files from the computer joins them, like the paperclip. */}
          <div
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void addFiles([...e.dataTransfer.files]);
            }}
            className={[
              'rounded-xl border bg-white/[0.02] transition-colors',
              dragOver ? 'border-brand-violet bg-brand-accent/10' : 'border-brand-border focus-within:border-brand-accent/50',
            ].join(' ')}
          >
          <div className="flex flex-wrap items-center gap-1 px-2 pt-2">
            <BranchChip
              projectId={projectId}
              repos={repos}
              choice={choice}
              onChoice={(c, views) => void changeBranch(c, views)}
              branch={branch}
              edits={editsFiles(mode)}
              locked={busy}
              started={messages.length > 0}
            />
            {held && (
              <BranchCheckModal
                warning={held.warning}
                onClose={() => setHeld(null)}
                onSend={() => { const h = held; setHeld(null); void send(h.text, h.mode, h.files, true); }}
                onFollow={async () => {
                  const h = held;
                  setHeld(null);
                  // Each pinned view goes back to following the chat, one call per repo and view.
                  for (const v of h.warning.views) await git.show(v.view, null, v.repo);
                  void send(h.text, h.mode, h.files, true);
                }}
              />
            )}
            <AttachmentChips
              items={attachments}
              onRemove={(key) => setAttachments((prev) => prev.filter((a) => attachmentKey(a) !== key))}
            />
          </div>
          <ComposerBox
            ref={composerRef}
            projectId={projectId}
            chatId={history.activeId}
            mode={mode}
            busy={busy}
            hasQueue={queue.length > 0}
            uploading={uploading}
            stopping={stoppingChatId === history.activeId}
            onSubmit={onComposerSubmit}
            onStop={onStopActive}
            onPasteFiles={(files) => void addFiles(files)}
            controls={(
              <>
                <ModePicker mode={mode} onMode={setMode} disabled={busy} />
                <ModelPicker
                  key={`${cursorListSize}-${hostedListSize}`}
                  model={model}
                  connected={connected}
                  cursor={cursorModels}
                  hosted={hosted !== false}
                  onModel={setModel}
                />
                <GenControls model={model} gen={gen} onChange={setGen} />
                <button
                  type="button"
                  onClick={() => setAutoModel((v) => !v)}
                  aria-pressed={autoModel}
                  title={autoModel
                    ? 'Auto: small and medium changes run on the cheap model, hard ones on the model you picked'
                    : 'Every turn runs on the model you picked'}
                  className={[
                    'h-6 px-2 rounded-full text-[11px] border transition-colors',
                    autoModel ? 'border-brand-accent/60 text-brand-violet bg-brand-accent/10'
                      : 'border-brand-border text-brand-mute hover:text-brand-text',
                  ].join(' ')}
                >
                  Auto
                </button>
                <div className="flex-1" />
                <AttachButton
                  projectId={projectId}
                  count={attachments.length}
                  uploading={uploading}
                  onAdd={addAttachments}
                  onFiles={(files) => void addFiles(files)}
                  disabled={busy}
                />
              </>
            )}
          />
          </div>
        </div>

        {/* ── Footer hint ───────────────────────────────────────── */}
        <div className="flex-shrink-0 h-6 px-3 flex items-center gap-2 text-[10px] text-brand-mute border-t border-brand-border bg-brand-panel/60">
          <Keyboard size={10} />
          <span className="font-mono">⌘K</span> focus ·
          <span className="font-mono">⌘⏎</span> send ·
          drag the left edge to resize
        </div>
    </aside>
  );
}
