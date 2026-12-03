/**
 * The project's git versions, one store per project shared by every
 * screen that shows them (Git tab, graph chips, Repos, Live, the chat's
 * branch check). It loads once; a change made anywhere updates them all.
 * The server reads branches as last fetched, so a load never waits on
 * GitHub; only ``load(true)`` (the Fetch button) asks the remotes.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { useApi, type GitMoveResult, type GitState, type GitView, type RepoGit } from '../../api/client';
import { getChat, updateChat } from '../chat/chatStore';

type Entry = {
  state: GitState | null;
  /** What is running: 'load', 'fetch', or a change's label. */
  busy: string | null;
  error: string | null;
  result: GitMoveResult | null;
};

const EMPTY: Entry = { state: null, busy: null, error: null, result: null };
const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
const loaders = new Map<string, (refresh?: boolean) => Promise<void>>();
const polling = new Set<string>();

function put(projectId: string, patch: Partial<Entry>) {
  // ``{...a, ...b}``: a new object, so React sees the change.
  entries.set(projectId, { ...(entries.get(projectId) ?? EMPTY), ...patch });
  listeners.get(projectId)?.forEach((notify) => notify());
}

/** Read the state again (no fetch), e.g. after a chat turn committed. */
export function reloadGit(projectId: string) {
  void loaders.get(projectId)?.();
}

export function useGit(projectId: string) {
  const api = useApi();
  // ``useSyncExternalStore(subscribe, snapshot)``: re-render this component
  // whenever the shared entry for the project changes.
  const entry = useSyncExternalStore(
    useCallback((notify: () => void) => {
      const set = listeners.get(projectId) ?? new Set();
      set.add(notify);
      listeners.set(projectId, set);
      return () => { set.delete(notify); };
    }, [projectId]),
    () => entries.get(projectId) ?? EMPTY,
  );

  const load = useCallback(async (refresh = false) => {
    put(projectId, { busy: refresh ? 'fetch' : 'load' });
    try {
      const state = await api.getGit(projectId, refresh);
      put(projectId, { state, error: null });
      // While the server redraws the graph, ask again until it is done; one
      // timer per project however many screens use the store.
      if (state.graph_drawing && !polling.has(projectId)) {
        polling.add(projectId);
        setTimeout(() => { polling.delete(projectId); reloadGit(projectId); }, 4000);
      }
    } catch (e) {
      put(projectId, { error: e instanceof Error ? e.message : String(e) });
    } finally {
      put(projectId, { busy: null });
    }
  }, [api, projectId]);

  useEffect(() => {
    loaders.set(projectId, load);
    const cur = entries.get(projectId);
    if (!cur?.state && !cur?.busy) void load();
  }, [load, projectId]);

  /** Run a change; its response carries Évariste's check and the new state. */
  const change = useCallback(async (label: string, run: () => Promise<GitMoveResult>) => {
    put(projectId, { busy: label, error: null });
    try {
      const res = await run();
      put(projectId, { result: res, state: res.state });
      return res;
    } catch (e) {
      put(projectId, { error: e instanceof Error ? e.message : String(e) });
      return null;
    } finally {
      put(projectId, { busy: null });
    }
  }, [projectId]);

  /** ``moveChat`` (on unless the chat itself asks): the open conversation
   *  then works on what is checked out, instead of sending its old branch
   *  back on the next turn and undoing the switch. */
  const switchTo = useCallback(
    async (branch: string, repo?: string | null,
           { moveChat = true, ...opts }: { create?: boolean; views?: GitView[]; moveChat?: boolean } = {}) => {
      const res = await change(`switch:${repo ?? '*'}`, () => api.gitSwitch(projectId, branch, repo, opts));
      if (res && moveChat && (opts.views ?? ['chat']).includes('chat')) followCheckout(projectId, res.state);
      return res;
    },
    [api, change, projectId],
  );
  const pull = useCallback(
    (repo?: string | null) => change(`pull:${repo ?? '*'}`, () => api.gitPull(projectId, repo)),
    [api, change, projectId],
  );
  const commit = useCallback(
    (message: string, repo?: string | null) =>
      change(`commit:${repo ?? '*'}`, () => api.gitCommit(projectId, message, repo)),
    [api, change, projectId],
  );
  const push = useCallback(
    (repo?: string | null) => change(`push:${repo ?? '*'}`, () => api.gitPush(projectId, repo)),
    [api, change, projectId],
  );
  const discard = useCallback(
    (repo?: string | null) => change(`discard:${repo ?? '*'}`, () => api.gitDiscard(projectId, repo)),
    [api, change, projectId],
  );
  /** Show ``branch`` in the graph or Live, or follow the chat with ``null``. */
  const show = useCallback(
    (view: 'graph' | 'live', branch: string | null, repo?: string | null) =>
      change(`${view}:${repo ?? '*'}`, () => api.gitView(projectId, view, branch, repo)),
    [api, change, projectId],
  );

  return {
    ...entry, load, switchTo, pull, commit, push, discard, show,
    clearResult: () => put(projectId, { result: null }),
  };
}

/** Point the open conversation at each repo's checked-out branch, unless a
 *  turn is running (it holds the branch it started on). */
function followCheckout(projectId: string, state: GitState) {
  if (getChat(projectId).turn) return;
  const branches = Object.fromEntries(state.repos.filter((r) => r.current).map((r) => [r.repo, r.current]));
  updateChat(projectId, { choice: { kind: 'pick', branches }, branch: null });
}

/** The branch a view of this repo is on. */
export function branchOf(repo: RepoGit, view: GitView): string {
  if (view === 'graph') return repo.graph_pin ?? repo.current;
  if (view === 'live') return repo.live_pin ?? repo.current;
  return repo.current;
}

export const shortSha = (sha: string | null | undefined) => (sha ? sha.slice(0, 7) : '—');
export const shortRepo = (repo: string) => repo.split('/').pop() ?? repo;

/** ``3 min ago`` from a Unix time in seconds. */
export function ago(at: number | null | undefined): string {
  if (!at) return 'never';
  const s = Math.max(0, Date.now() / 1000 - at);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
  return new Date(at * 1000).toLocaleDateString();
}
