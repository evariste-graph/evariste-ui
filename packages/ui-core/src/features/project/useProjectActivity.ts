/**
 * Live "where the agent is working" socket.
 *
 * The ask turn edits a checkout on the Fly machine. Each read or
 * write is published on ``/user/projects/{id}/activity``. This module
 * shares ONE WebSocket per ``projectId`` across every mounted caller
 * (ChatPane, LiveChip, ArchitectureMap, GraphView, Workbench) so the
 * browser does not open 4–5 duplicate sockets and parse every event
 * 4–5 times.
 *
 * The token is the same Clerk JWT the REST client uses. Browsers
 * cannot set an Authorization header on a WebSocket, so it travels
 * as ``?token=``.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { DbApprovalView } from '../../api/client';
import { checkServerDeployReload } from '../../deployReload';
import { useCoreHost } from '../../ports';

/** A developer whose editor is linked to this project (``evariste link``). */
export type LiveSession = {
  who: string;
  repo: string | null;
  branch: string | null;
  since: number;
  last_seen: number;
  last_tool: string | null;
};

export type WorkEvent = {
  type: 'focus' | 'edit' | 'done' | 'graph' | 'presence';
  tool: string;
  path: string;
  node_ids: string[];
  branch?: string | null;
  version?: string | null;
  /** Set when the event comes from a linked editor, not the dashboard chat. */
  who?: string | null;
  repo?: string | null;
  sessions?: LiveSession[];
  /** ``evariste`` when a graph tool, not a file, caused the event. */
  via?: 'evariste' | null;
  /** The note an ``annotate`` call left on the node. */
  label?: string | null;
  /** On ``done``: how many landed nodes were stamped as verified memory. */
  verified?: number;
};

/** A chat turn as it happens: thinking and answer text, and each tool call.
 *  ``evariste`` marks a call into Évariste's graph tools. */
export type ChatEvent =
  | { type: 'chat'; kind: 'thinking' | 'text' | 'status'; text: string }
  | { type: 'chat'; kind: 'step'; tool: string; target: string; evariste?: boolean };

const LANDED_GLOW_MS = 8000;

type ActivitySnapshot = {
  active: Set<string>;
  focus: WorkEvent | null;
  sessions: LiveSession[];
};

const EMPTY_SET: Set<string> = new Set();
const EMPTY_SESSIONS: LiveSession[] = [];
const EMPTY_SNAPSHOT: ActivitySnapshot = {
  active: EMPTY_SET,
  focus: null,
  sessions: EMPTY_SESSIONS,
};

/** Project events that are neither chat nor file work (e.g. a database approval changed). */
export type ProjectEvent = { type: 'db_approval'; approval: DbApprovalView };
type Channel = {
  snapshot: ActivitySnapshot;
  listeners: Set<() => void>;
  chatListeners: Set<(ev: ChatEvent) => void>;
  eventListeners: Set<(ev: ProjectEvent) => void>;
  refs: number;
  socket: WebSocket | null;
  fade?: ReturnType<typeof setTimeout>;
  retry?: ReturnType<typeof setTimeout>;
  closeTimer?: ReturnType<typeof setTimeout>;
  tries: number;
  cancelled: boolean;
  getToken: () => Promise<string | null>;
  requiresAuth: boolean;
};

const channels = new Map<string, Channel>();

function notifyChannel(ch: Channel) {
  ch.listeners.forEach((fn) => fn());
}

function startChannel(projectId: string, ch: Channel) {
  ch.cancelled = false;
  const again = () => {
    if (ch.cancelled) return;
    ch.retry = setTimeout(() => { void connect(); }, Math.min(15_000, 500 * 2 ** ch.tries));
    ch.tries += 1;
  };

  const connect = async () => {
    const token = ch.requiresAuth ? await ch.getToken() : null;
    if (ch.cancelled) return;
    if (ch.requiresAuth && !token) {
      again();
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const base = `${proto}//${window.location.host}/user/projects/${encodeURIComponent(projectId)}/activity`;
    const socket = new WebSocket(
      token ? `${base}?token=${encodeURIComponent(token)}` : base,
    );
    ch.socket = socket;
    socket.onopen = () => {
      const wasReconnect = ch.tries > 0;
      ch.tries = 0;
      if (wasReconnect) {
        void checkServerDeployReload();
      }
    };
    socket.onclose = again;
    socket.onmessage = (ev) => {
      let raw: WorkEvent | ChatEvent | ProjectEvent | { type: 'ping' };
      try {
        raw = JSON.parse(String(ev.data)) as WorkEvent | ChatEvent | ProjectEvent | { type: 'ping' };
      } catch {
        return;
      }
      if (raw.type === 'ping') return;
      if (raw.type === 'db_approval') {
        const event = raw;
        ch.eventListeners.forEach((cb) => cb(event));
        return;
      }
      if (raw.type === 'chat') {
        ch.chatListeners.forEach((cb) => cb(raw));
        return;
      }
      const msg = raw;
      if (msg.type === 'presence') {
        ch.snapshot = {
          ...ch.snapshot,
          sessions: msg.sessions ?? EMPTY_SESSIONS,
        };
        notifyChannel(ch);
        return;
      }
      clearTimeout(ch.fade);
      ch.snapshot = {
        ...ch.snapshot,
        focus: msg,
        active: new Set(msg.node_ids ?? []),
      };
      notifyChannel(ch);
      if (msg.type === 'done') {
        ch.fade = setTimeout(() => {
          ch.snapshot = {
            ...ch.snapshot,
            active: EMPTY_SET,
            focus: null,
          };
          notifyChannel(ch);
        }, LANDED_GLOW_MS);
      }
    };
  };
  void connect();
}

function acquireChannel(
  projectId: string,
  getToken: () => Promise<string | null>,
  requiresAuth: boolean,
): Channel {
  let ch = channels.get(projectId);
  if (!ch) {
    ch = {
      snapshot: EMPTY_SNAPSHOT,
      listeners: new Set(),
      chatListeners: new Set(),
      eventListeners: new Set(),
      refs: 0,
      socket: null,
      tries: 0,
      cancelled: false,
      getToken,
      requiresAuth,
    };
    channels.set(projectId, ch);
    startChannel(projectId, ch);
  } else {
    ch.getToken = getToken;
    ch.requiresAuth = requiresAuth;
    if (ch.closeTimer) {
      clearTimeout(ch.closeTimer);
      ch.closeTimer = undefined;
    }
    if (ch.cancelled) {
      startChannel(projectId, ch);
    }
  }
  ch.refs += 1;
  return ch;
}

function releaseChannel(projectId: string, ch: Channel) {
  ch.refs = Math.max(0, ch.refs - 1);
  if (ch.refs > 0) return;
  // Brief grace window so tab switches inside a project do not tear down and reopen the socket.
  ch.closeTimer = setTimeout(() => {
    if (ch.refs > 0) return;
    ch.cancelled = true;
    clearTimeout(ch.fade);
    clearTimeout(ch.retry);
    ch.socket?.close();
    ch.socket = null;
    channels.delete(projectId);
  }, 1500);
}

/** Call ``onEvent`` for each project event on the shared socket. */
export function useProjectEvent(projectId: string | null, onEvent: (ev: ProjectEvent) => void): void {
  const { getToken, requiresAuth } = useCoreHost();
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!projectId) return;
    const ch = acquireChannel(projectId, getToken, requiresAuth);
    const cb = (ev: ProjectEvent) => { onEventRef.current(ev); };
    ch.eventListeners.add(cb);
    return () => {
      ch.eventListeners.delete(cb);
      releaseChannel(projectId, ch);
    };
  }, [projectId, getToken, requiresAuth]);
}

export function useProjectActivity(
  projectId: string | null,
  onChat?: (ev: ChatEvent) => void,
): {
  active: Set<string>;
  focus: WorkEvent | null;
  sessions: LiveSession[];
} {
  const { getToken, requiresAuth } = useCoreHost();
  const onChatRef = useRef(onChat);
  onChatRef.current = onChat;

  useEffect(() => {
    if (!projectId) return;
    const ch = acquireChannel(projectId, getToken, requiresAuth);
    const chatCb = (ev: ChatEvent) => { onChatRef.current?.(ev); };
    ch.chatListeners.add(chatCb);
    return () => {
      ch.chatListeners.delete(chatCb);
      releaseChannel(projectId, ch);
    };
  }, [projectId, getToken, requiresAuth]);

  const subscribe = useCallback((notify: () => void) => {
    if (!projectId) return () => {};
    let ch = channels.get(projectId);
    if (!ch) {
      ch = acquireChannel(projectId, getToken, requiresAuth);
      releaseChannel(projectId, ch);
    }
    ch.listeners.add(notify);
    return () => { ch?.listeners.delete(notify); };
  }, [projectId, getToken, requiresAuth]);

  const getSnapshot = useCallback((): ActivitySnapshot => {
    if (!projectId) return EMPTY_SNAPSHOT;
    return channels.get(projectId)?.snapshot ?? EMPTY_SNAPSHOT;
  }, [projectId]);

  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_SNAPSHOT);
}
