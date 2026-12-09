/**
 * Live preview, and under it each repo's branch and push.
 *
 * Push sends the Évariste branch. Preview is a localhost watch
 * process proxied under ``/live/``.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, ExternalLink, Eye, GitCommitHorizontal, Loader2, Link2, Play, RotateCw, Smartphone, Square, Upload } from 'lucide-react';

import { useApi } from '../../api/client';
import type { MyAccess, PreviewApp, RepoGit, WorkspaceRepoState, WorkspaceState } from '../../api/types';
import { useCoreHost } from '../../ports';
import { Button } from '../../ui/Button';
import { askInChat } from '../chat/askBus';
import { createChat } from '../chat/chatStore';
import { BranchSelect, BulkBar, SelectBox, sharedBranches, useSelection } from './Bulk';
import { ViewPicker } from './GitPanel';
import { OnPhone } from './OnPhone';
import { PhoneFrame } from './PhoneFrame';
import { ServiceLogRow, usePreviewLogs, type PreviewLogBucket } from './PreviewBuildStream';
import { useProjectActivity } from './useProjectActivity';
import { useGit } from './useGit';

/**
 * The page the preview iframe was on, kept per project.
 *
 * The preview is proxied under ``/live/`` on this origin, so the
 * iframe's address is readable. It is sampled on each load and once a
 * second (single-page apps move with ``pushState``, which fires no
 * load). A saved page is used only while it belongs to ``base``, the
 * app shown now. A cross-origin preview throws on read: nothing is
 * saved and the iframe opens on ``base``.
 */
function useRememberedPage(projectId: string, base: string | null) {
  const key = `ev.live.page.${projectId}`;
  const frameRef = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
    if (!base) return;
    const root = new URL(base, window.location.href).href;
    const origin = window.location.origin;
    const sample = () => {
      const win = frameRef.current?.contentWindow;
      if (!win) return;
      try {
        const href = win.location.href;
        // Previewed SPAs that accidentally navigate outside `/p/{hash}/`
        // onto Évariste's own origin get redirected back to `root`.
        if (href.startsWith(origin) && !href.startsWith(root)) {
          win.location.replace(root);
        }
      } catch { /* another origin: the browser hides the address */ }
    };
    const frame = frameRef.current;
    frame?.addEventListener('load', sample);
    const t = window.setInterval(sample, 1000);
    return () => { frame?.removeEventListener('load', sample); window.clearInterval(t); };
  }, [base, key]);
  return { src: base, frameRef };
}

export function Workbench({
  projectId,
  refreshKey,
}: {
  projectId: string;
  refreshKey?: number;
}) {
  const api = useApi();
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Same socket GraphView uses. `focus` is the latest event; a
  // `graph` or `done` type means the checkout just changed, so
  // this tab reloads heads instead of showing a stale SHA.
  const { focus } = useProjectActivity(projectId);
  const git = useGit(projectId);

  // Builds can keep the server from answering a poll or two; only a
  // streak of failures is worth a line above the preview.
  const pollFailures = useRef(0);
  const load = useCallback(async () => {
    try {
      const next = await api.getWorkspace(projectId);
      setState(next);
      setError(null);
      pollFailures.current = 0;
    } catch (e) {
      pollFailures.current += 1;
      if (pollFailures.current < 3) return;
      const message = e instanceof Error ? e.message : String(e);
      setError(/API 50[234]/.test(message)
        ? 'Évariste is busy (the apps are building) and is not answering yet. Retrying…'
        : message);
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  // While a preview is up, poll its status so the overlay can move from
  // "starting" to "ready" (or to "crashed") on its own — the dev server
  // inside the sandbox comes up seconds after the server flips
  // ``preview_running``, and it can die later without any user action.
  const previewRunning = !!state?.preview_running;
  useEffect(() => {
    if (!previewRunning) return;
    const t = window.setInterval(() => { void load(); }, 4000);
    return () => window.clearInterval(t);
  }, [previewRunning, load]);

  // The frontend shown in the iframe. It stays chosen across reloads
  // while that app is still in the preview; if the saved choice is still
  // compiling while another frontend is already ready, show the ready one
  // first so the UI is accessible immediately.
  const shownKey = `ev.live.shown.${projectId}`;
  const [shown, setShownRaw] = useState<string | null>(() => localStorage.getItem(shownKey));
  const setShown = (url: string) => { localStorage.setItem(shownKey, url); setShownRaw(url); };
  const frontendApps = (state?.preview_apps ?? []).filter((a): a is PreviewApp & { url: string } => Boolean(a.url));
  const pickedApp = shown ? frontendApps.find((a) => a.url === shown) ?? null : null;
  const firstReadyFront = frontendApps.find((a) => a.running && a.ready !== false) ?? null;
  const previewUrl =
    pickedApp && (pickedApp.ready !== false || !firstReadyFront)
      ? pickedApp.url
      : (firstReadyFront?.url ?? state?.preview_url ?? null);

  async function run(label: string, fn: () => Promise<WorkspaceState | void>) {
    setBusy(label);
    setError(null);
    try {
      const next = await fn();
      if (next) setState(next);
      else await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const running = !!(state?.preview_running && previewUrl);
  const { src, frameRef } = useRememberedPage(projectId, running ? previewUrl : null);

  const refreshFrame = useCallback(() => {
    const win = frameRef.current?.contentWindow;
    if (win) {
      try {
        win.location.reload();
        return;
      } catch {
        // Cross-origin fallback: bump the iframe key.
      }
    }
    setReloadNonce((n) => n + 1);
  }, [frameRef]);

  useEffect(() => {
    if (focus?.type === 'graph' || focus?.type === 'done') {
      void load();
      // When a chat turn lands code edits (`focus.branch` is set), smoothly
      // reload the live preview frame in place so the new UI/API response
      // appears immediately (just like saving a file locally).
      if (focus.type === 'done' && focus.branch) {
        const t = window.setTimeout(refreshFrame, 350);
        return () => window.clearTimeout(t);
      }
    }
  }, [focus, load, refreshFrame]);

  // Preview readiness, so a blank iframe is never an unexplained white box:
  // it reads as "starting" until the app is actually up AND the frame has
  // painted, or "crashed" when the server reports it stopped with errors.
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [clientErrors, setClientErrors] = useState<string[]>([]);
  // Bumped to force the iframe to reload (the "up but blank" escape hatch).
  const [reloadNonce, setReloadNonce] = useState(0);
  // A new app or a manual reload starts over at "not painted yet".
  useEffect(() => {
    setFrameLoaded(false);
    setClientErrors([]);
  }, [previewUrl, reloadNonce]);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const data = e.data as { type?: unknown; errors?: unknown } | null;
      if (!data || data.type !== 'evariste-preview-client-error') return;
      if (Array.isArray(data.errors)) {
        setClientErrors(data.errors.map((item) => String(item)).filter(Boolean));
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);
  const shownApp = (state?.preview_apps ?? []).find((a) => a.url === previewUrl) ?? null;
  // The app's own process state wins; with no per-app signal, fall back to
  // whether the frame has fired its load event.
  const appUp = shownApp ? shownApp.running && (shownApp.ready ?? true) : frameLoaded;
  // The frame loaded the "Building…" page while the app compiled; once the
  // app answers, load it again so the real app replaces that page.
  const shownReady = shownApp?.ready ?? true;
  const wasReady = useRef(shownReady);
  useEffect(() => {
    if (shownReady && !wasReady.current) setReloadNonce((n) => n + 1);
    wasReady.current = shownReady;
  }, [shownReady]);
  const previewErrors = state?.preview_errors ?? [];
  const failedApps = useMemo(
    () => (state?.preview_apps ?? []).filter((a) => a.failed),
    [state?.preview_apps],
  );
  const shownFailed = !!shownApp?.failed;
  const previewStatus: 'crashed' | 'failed' | 'starting' | 'ready' =
    shownFailed ? 'failed'
      : previewErrors.length > 0 && !appUp ? 'crashed'
        : appUp && frameLoaded ? 'ready'
          : 'starting';

  // A Live app stuck after a compile error: open chat once per failure
  // fingerprint and let the agent fix it. Dedupes across the 4s poll.
  const askedFail = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const app of failedApps) {
      if (!app.log) continue;
      const key = `${app.repo}::${app.log.split('\n')[0]}`;
      if (askedFail.current.has(key)) continue;
      askedFail.current.add(key);
      const chatId = createChat(projectId);
      const short = app.repo.includes('__') ? app.repo.split('__').pop()! : app.repo;
      askInChat({
        projectId,
        chatId,
        newChat: true,
        mode: 'agent',
        branchName: `evariste/fix-live-${short.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 40)}`,
        text: [
          `Live failed to start \`${app.repo}\` (${app.kind}).`,
          'It is not still "starting" — the build/compile failed and the process is idle.',
          'Fix the error so the app runs again in Live. Prefer the smallest change that compiles.',
          '',
          'Error from the Live log:',
          '```',
          app.log,
          '```',
        ].join('\n'),
      });
    }
    // Drop fingerprints for apps that recovered so a later failure can re-ask.
    for (const key of [...askedFail.current]) {
      const repo = key.slice(0, key.indexOf('::'));
      const still = failedApps.some((a) => a.repo === repo);
      if (!still) askedFail.current.delete(key);
    }
  }, [failedApps, projectId]);

  // What you may do here (team grants). Until it loads, Push stays on:
  // the server refuses a push you may not make anyway.
  const [me, setMe] = useState<MyAccess | null>(null);
  const { isLocalMode } = useCoreHost();
  useEffect(() => {
    if (isLocalMode) return;
    let live = true;
    api.getProjectAccess(projectId).then((v) => { if (live) setMe(v.me); }).catch(() => {});
    return () => { live = false; };
  }, [api, isLocalMode, projectId]);
  const canPush = !me || me.level === 'write' || me.level === 'owner';
  const canPushMain = !!me && (me.level === 'owner' || (me.level === 'write' && me.can_push_main));

  // Ticked repos, for one branch or one push across several.
  const workspaceRepos = state?.repos;
  const repoNames = useMemo(() => (workspaceRepos ?? []).map((r) => r.name), [workspaceRepos]);
  const pick = useSelection(repoNames);
  const pickedGit = (git.state?.repos ?? []).filter((g) => pick.selected.includes(g.repo));
  // What the last push said, per repo, shown on its row for a few seconds.
  const [notes, setNotes] = useState<Record<string, PushNote>>({});
  // A success fades after a few seconds; a failure stays until dismissed.
  useEffect(() => {
    if (!Object.values(notes).some((n) => n.ok)) return;
    const t = window.setTimeout(() => setNotes((all) =>
      Object.fromEntries(Object.entries(all).filter(([, n]) => !n.ok))), 8000);
    return () => window.clearTimeout(t);
  }, [notes]);
  const dismissNote = (name: string) => setNotes((all) =>
    Object.fromEntries(Object.entries(all).filter(([n]) => n !== name)));
  const pushRepos = (names: string[], onto_default = false) => run(
    names.length > 1 ? 'push-bulk' : `push-${names[0]}`,
    async () => {
      const said: Record<string, PushNote> = {};
      // One repo after another: each push is its own git operation on the server.
      for (const name of names) {
        try {
          const out = await api.pushWorkspace(projectId, name, onto_default);
          for (const r of out.repos) {
            said[r.repo] = r.ok
              ? { ok: true, text: r.committed ? 'committed and pushed' : 'pushed' }
              : { ok: false, text: r.message || 'push failed' };
          }
        } catch (e) {
          said[name] = { ok: false, text: e instanceof Error ? e.message : String(e) };
        }
      }
      setNotes(said);
    },
  );
  /** Commit only (no push). Message defaults so one click is enough. */
  const commitRepos = (names: string[]) => {
    const message = window.prompt(
      names.length === 1
        ? `Commit message for ${shortRepo(names[0]!)}`
        : `Commit message for ${names.length} repos`,
      'Save work in progress',
    );
    if (message == null || !message.trim()) return;
    void run(
      names.length > 1 ? 'commit-bulk' : `commit-${names[0]}`,
      async () => {
        const said: Record<string, PushNote> = {};
        for (const name of names) {
          const res = await git.commit(message.trim(), name);
          if (!res) {
            said[name] = { ok: false, text: git.error || 'commit failed' };
            continue;
          }
          const row = res.repos.find((r) => r.repo === name);
          said[name] = {
            ok: !!row?.ok,
            text: row?.ok
              ? (row.message === 'Nothing to commit' ? 'nothing to commit' : 'committed')
              : (row?.message || 'commit failed'),
          };
        }
        setNotes(said);
        await load();
      },
    );
  };
  const pushAll = (onto_default: boolean) => {
    const names = pick.selected;
    if (onto_default && !window.confirm(
      `Fast-forward the default branch of ${names.map(shortRepo).join(', ')} to their branch?`)) return;
    void pushRepos(names, onto_default);
  };
  // Repos whose Run was just pressed: they read as starting before the server answers.
  const [pending, setPending] = useState<string[]>([]);
  const runApps = async (names: string[]) => {
    setPending((p) => [...new Set([...p, ...names])]);
    await run('run', () => api.runPreviewApps(projectId, names));
    setPending((p) => p.filter((n) => !names.includes(n)));
  };
  // Repos moving Live to another branch, with the branch ('' is the chat's).
  const [moving, setMoving] = useState<Record<string, string>>({});
  const moveLive = async (names: string[], branch: string | null) => {
    setMoving((m) => ({ ...m, ...Object.fromEntries(names.map((n) => [n, branch ?? ''])) }));
    try {
      for (const name of names) await git.show('live', branch, name);
      await load();
    } finally {
      setMoving((m) => Object.fromEntries(Object.entries(m).filter(([n]) => !names.includes(n))));
    }
  };
  const stopApps = (names: string[]) => run('stop', () => api.stopPreview(projectId, names));
  const appOf = (name: string) => (state?.preview_apps ?? []).find((a) => a.repo === name) ?? null;
  // Ticked repos split like each row's own buttons: not started, or started.
  const runningPicked = pick.selected.filter((n) => appOf(n)?.running);
  const idlePicked = pick.selected.filter((n) => !appOf(n)?.running);
  const dirtyPicked = pick.selected.filter((n) =>
    (state?.repos ?? []).find((r) => r.name === n)?.dirty);
  const frameBox = useRef<HTMLDivElement>(null);
  const showApp = (url: string) => {
    setShown(url);
    frameBox.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // The branch each ticked repo is live on: the one it is moving to, its
  // running app's, the one Live is pinned to, else the chat's checkout.
  const gitOf = (name: string) => git.state?.repos.find((g) => g.repo === name) ?? null;
  const liveBranchOf = (name: string) =>
    moving[name] || appOf(name)?.branch || gitOf(name)?.live_pin || gitOf(name)?.current
    || (state?.repos ?? []).find((r) => r.name === name)?.branch || '';
  const pickedBranches = [...new Set(pick.selected.map(liveBranchOf))];
  const pickedLive = pickedBranches.length === 1 ? pickedBranches[0] || undefined : pickedBranches.length > 1 ? null : undefined;
  const permanentPath = state?.preview_hash
    ? `/p/${state.preview_hash}/`
    : (previewUrl && previewUrl.startsWith('/p/') ? previewUrl : null);
  const permanentHref = permanentPath
    ? new URL(permanentPath, window.location.origin).href
    : null;
  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    if (!permanentHref) return;
    try {
      await navigator.clipboard.writeText(permanentHref);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy the preview link.');
    }
  };
  const logBuckets = usePreviewLogs(
    projectId,
    Boolean(state?.preview_running) || busy === 'preview',
  );

  return (
    <div className="space-y-3">
      {/* Top bar: service switcher + link/reload on the left, only Launch all / Stop all on the right */}
      <div className="flex flex-wrap items-center justify-between gap-3 min-h-8">
        <div className="flex flex-wrap items-center gap-3 min-w-0 text-[13px] text-brand-mute">
          {running ? (
            <PreviewApps
              apps={state?.preview_apps ?? []}
              repos={(state?.repos ?? []).map((r) => r.name)}
              shown={previewUrl!}
              onShow={setShown}
            />
          ) : state && !state.repos.length ? (
            'Connect GitHub or Bitbucket, then ask in the chat.'
          ) : null}
          {permanentHref ? (
            <div className="inline-flex items-center gap-1.5">
              <a
                href={permanentHref}
                target="_blank"
                rel="noreferrer"
                className="text-[12px] text-brand-accent inline-flex items-center gap-1"
                title="Permanent preview link — same URL every time"
              >
                <Link2 size={11} /> {state?.preview_hash ? state.preview_hash.slice(0, 8) : 'preview'}
              </a>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => void copyLink()}
                title={permanentHref}
              >
                <Copy size={11} className="mr-1" />
                {copied ? 'Copied' : 'Copy link'}
              </Button>
            </div>
          ) : null}
          {state?.preview_running && previewUrl ? (
            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[12px] text-brand-accent inline-flex items-center gap-1"
            >
              <ExternalLink size={11} /> Open in a tab
            </a>
          ) : null}
          {running ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy !== null}
              onClick={refreshFrame}
              title="Reload the preview frame"
            >
              <RotateCw size={11} className="mr-1" /> Reload
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!state?.preview_running && (state?.repos.length ?? 0) > 0 ? (
            <Button
              size="sm"
              variant="primary"
              disabled={busy !== null}
              onClick={() => run('preview', () => api.startPreview(projectId))}
              title="Start every frontend and backend Évariste can run"
            >
              <Play size={12} className="mr-1" />
              {busy === 'preview' ? 'Launching…' : 'Launch all'}
            </Button>
          ) : null}
          {state?.preview_running ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy !== null}
              onClick={() => run('stop', () => api.stopPreview(projectId))}
            >
              <Square size={10} className="mr-1" />
              Stop all
            </Button>
          ) : null}
        </div>
      </div>
      {error ? <p className="text-[12px] text-brand-danger">{error}</p> : null}
      {!state?.preview_running && (state?.repos.length ?? 0) > 0 && (
        <p className="text-[11.5px] text-brand-mute">
          Press <span className="text-brand-text">Launch app</span> to start every frontend and
          backend together — you do not need to tick repos. Per-repo Run is for advanced cases.
          The first start installs dependencies (about a minute). Expo apps open in Expo Go;
          Flutter runs as web in a phone frame.
        </p>
      )}
      {/* When a preview is running its errors surface inside the overlay;
          this line is for a stopped preview that left errors behind. */}
      {!running && previewErrors.length > 0 && (
        <div className="text-[11.5px] text-brand-danger space-y-0.5">
          <p>The last preview stopped:</p>
          {previewErrors.map((line) => (
            <p key={line} className="font-mono break-all">{line}</p>
          ))}
        </div>
      )}
      {failedApps.length > 0 && (
        <div className="ev-pop rounded-lg border border-brand-danger/40 bg-brand-danger/10 px-3 py-2 text-[12px] text-brand-danger space-y-1">
          <p className="font-medium">
            {failedApps.length === 1
              ? `${shortRepo(failedApps[0].repo)} failed to build — chat is fixing it.`
              : `${failedApps.length} Live apps failed to build — chat is fixing them.`}
          </p>
          {failedApps.map((a) => (
            <p key={a.repo} className="font-mono text-[11px] break-all opacity-90">
              {a.log?.split('\n')[0]}
            </p>
          ))}
        </div>
      )}
      {clientErrors.length > 0 && (
        <div className="ev-pop rounded-lg border border-brand-danger/40 bg-brand-danger/10 px-3 py-2 text-[12px] text-brand-danger space-y-1">
          <p className="font-medium">Preview hit a browser runtime error:</p>
          {clientErrors.map((msg) => (
            <p key={msg} className="font-mono text-[11px] break-all opacity-90">{msg}</p>
          ))}
        </div>
      )}
      {running ? (
        <div ref={frameBox} className="relative w-full h-[72vh] scroll-mt-4">
          {shownApp?.device === 'phone' ? (
            <PhoneFrame>
              <iframe
                key={`${previewUrl}#${reloadNonce}`}
                ref={frameRef}
                title="Live preview (phone)"
                src={src ?? previewUrl!}
                onLoad={() => setFrameLoaded(true)}
                className="w-full h-full border-0 bg-white"
              />
            </PhoneFrame>
          ) : (
            <iframe
              key={`${previewUrl}#${reloadNonce}`}
              ref={frameRef}
              title="Live preview"
              src={src ?? previewUrl!}
              onLoad={() => setFrameLoaded(true)}
              className="w-full h-full border border-brand-border rounded-md bg-white"
            />
          )}
          {previewStatus !== 'ready' && (
            <PreviewOverlay
              status={previewStatus}
              app={shownApp}
              errors={previewErrors}
              busy={busy !== null}
              onRestart={() => run('preview', () => api.startPreview(projectId))}
            />
          )}
        </div>
      ) : null}
      {/* Under the app: what each repo runs, one quiet line each. */}
      {(state?.repos.length ?? 0) > 1 && (
        <BulkBar count={pick.selected.length} onClear={pick.clear}>
          {idlePicked.length > 0 && (
            <Button size="sm" variant="ghost" disabled={busy !== null}
                    onClick={() => void runApps(idlePicked)}
                    title={`Start ${idlePicked.map(shortRepo).join(', ')}`}>
              <Play size={11} className="mr-1" /> Run {idlePicked.length}
            </Button>
          )}
          {runningPicked.length > 0 && (
            <>
              <Button size="sm" variant="ghost" disabled={busy !== null}
                      onClick={() => void runApps(runningPicked)}
                      title={`Restart ${runningPicked.map(shortRepo).join(', ')}`}>
                <RotateCw size={11} className="mr-1" /> Restart {runningPicked.length}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy !== null}
                      onClick={() => void stopApps(runningPicked)}
                      title={`Stop ${runningPicked.map(shortRepo).join(', ')}`}>
                <Square size={10} className="mr-1" /> Stop {runningPicked.length}
              </Button>
            </>
          )}
          <span className="text-brand-mute">Live on</span>
          {/* A running app keeps its branch; stop it to pick another. */}
          <BranchSelect branches={sharedBranches(pickedGit)} placeholder="pick a branch"
                        current={pickedLive}
                        hint={runningPicked.length > 0 ? 'Running on this branch. Stop the apps to pick another.'
                          : pickedLive === null ? pickedBranches.join(', ') : undefined}
                        disabled={busy !== null || git.busy !== null || pick.selected.some((n) => appOf(n) !== null)}
                        onPick={(b) => void moveLive(pick.selected, b)} />
          {dirtyPicked.length > 0 && (
            <Button size="sm" variant="ghost" disabled={busy !== null || git.busy !== null}
                    onClick={() => commitRepos(dirtyPicked)}
                    title={`Commit ${dirtyPicked.map(shortRepo).join(', ')}`}>
              <GitCommitHorizontal size={11} className="mr-1" /> Commit {dirtyPicked.length}
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={busy !== null || !canPush} onClick={() => pushAll(false)}>
            <Upload size={11} className="mr-1" /> Push
          </Button>
          {canPushMain && (
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => pushAll(true)}>
              Push to main
            </Button>
          )}
        </BulkBar>
      )}
      {(state?.repos.length ?? 0) > 0 && (
        <div className="rounded-md border border-brand-border divide-y divide-brand-border">
          {state!.repos.length > 1 && (
            <label className="px-3 h-8 flex items-center gap-3 text-[11.5px] text-brand-mute">
              <SelectBox checked={pick.all} mixed={!pick.all && pick.selected.length > 0}
                         onChange={pick.toggleAll} label="Select every repo" />
              {pick.all ? 'Clear selection' : 'Select all'}
            </label>
          )}
          {state!.repos.map((repo) => (
            <RepoLine
              key={repo.name}
              projectId={projectId}
              selectable={state!.repos.length > 1}
              selected={pick.has(repo.name)}
              onSelect={() => pick.toggle(repo.name)}
              repo={repo}
              git={gitOf(repo.name)}
              disabled={busy !== null || git.busy !== null}
              onBranch={(b) => void moveLive([repo.name], b)}
              canPush={canPush}
              canPushMain={canPushMain}
              app={appOf(repo.name)}
              logBucket={logBuckets[repo.name]}
              pending={pending.includes(repo.name)}
              moving={moving[repo.name]}
              pushing={busy === `push-${repo.name}` || (busy === 'push-bulk' && pick.has(repo.name))}
              committing={busy === `commit-${repo.name}` || (busy === 'commit-bulk' && pick.has(repo.name))}
              note={notes[repo.name] ?? null}
              onDismissNote={() => dismissNote(repo.name)}
              shown={!!previewUrl && appOf(repo.name)?.url === previewUrl}
              onRun={() => void runApps([repo.name])}
              onStop={() => void stopApps([repo.name])}
              onPreview={showApp}
              onCommit={() => commitRepos([repo.name])}
              onPush={() => void pushRepos([repo.name])}
              onPushMain={() => {
                if (!window.confirm(`Fast-forward ${shortRepo(repo.name)}'s default branch to ${repo.branch}?`)) return;
                void pushRepos([repo.name], true);
              }}
            />
          ))}
          {git.error && (
            <p className="px-3 py-1.5 text-[12px] text-brand-danger">{git.error}</p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Covers the preview iframe while it is anything but a painted, running app,
 * so a white rectangle is never ambiguous: a spinner means "still starting",
 * a red panel with the captured errors means "it crashed".
 */
function PreviewOverlay({ status, app, errors, busy, onRestart }: {
  status: 'crashed' | 'failed' | 'starting';
  app: PreviewApp | null;
  errors: string[];
  busy: boolean;
  onRestart: () => void;
}) {
  const building = !!app && app.running && app.ready === false && !app.failed;
  const failLines = (app?.failed && app.log)
    ? app.log.split('\n').filter(Boolean)
    : errors;
  return (
    <div className="absolute inset-0 rounded-md flex items-center justify-center bg-brand-ink/85 backdrop-blur-sm">
      {status === 'starting' ? (
        <div className="flex flex-col items-center gap-2 text-brand-mute text-[13px] max-w-lg px-6 text-center">
          <Loader2 size={22} className="animate-spin text-brand-accent" />
          <p>{building ? `Building ${shortRepo(app.repo)}…` : 'Starting the app…'}</p>
          <p className="text-[11.5px]">
            {building
              ? 'The dev server is compiling. Large apps can take several minutes on the first build.'
              : 'The first start installs dependencies — this can take a minute.'}
          </p>
          {building && app.log && (
            <p className="text-[11px] font-mono text-brand-mute/80 break-all">{app.log}</p>
          )}
        </div>
      ) : status === 'failed' ? (
        <div className="flex flex-col items-center gap-3 max-w-lg px-6 text-center">
          <p className="text-[13px] font-medium text-brand-danger">
            {app ? `${shortRepo(app.repo)} failed to build` : 'Live failed to build'}
          </p>
          <p className="text-[11.5px] text-brand-mute">
            Chat was opened to fix this automatically. The process is idle until the code compiles.
          </p>
          {failLines.length > 0 && (
            <div className="max-h-40 w-full overflow-auto space-y-0.5 text-left text-[11.5px] font-mono text-brand-danger break-all">
              {failLines.map((line) => <p key={line}>{line}</p>)}
            </div>
          )}
          <Button size="sm" disabled={busy} onClick={onRestart}>
            {busy ? 'Restarting…' : 'Restart anyway'}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 max-w-md px-6 text-center">
          <p className="text-[13px] font-medium text-brand-danger">The app isn’t running — it stopped with an error.</p>
          {errors.length > 0 && (
            <div className="max-h-40 w-full overflow-auto space-y-0.5 text-left text-[11.5px] font-mono text-brand-danger break-all">
              {errors.map((line) => <p key={line}>{line}</p>)}
            </div>
          )}
          <Button size="sm" disabled={busy} onClick={onRestart}>
            {busy ? 'Launching…' : 'Launch app'}
          </Button>
        </div>
      )}
    </div>
  );
}

/** One repo under the app: its name, the branch Live runs (a select), push,
 *  and below it the collapsible one-line build & runtime log stream. */
function RepoLine({
  repo, git, disabled, canPush, canPushMain, onBranch, onCommit, onPush, onPushMain, selectable, selected, onSelect,
  app, logBucket, pending, shown, onRun, onStop, onPreview, projectId, moving, pushing, committing, note, onDismissNote,
}: {
  onDismissNote: () => void;
  projectId: string;
  /** This repo's app in the preview, if it has been started. */
  app: PreviewApp | null;
  /** Live SSE build & runtime log bucket for this repo. */
  logBucket?: PreviewLogBucket;
  /** Run was just pressed and the server has not answered yet. */
  pending: boolean;
  /** Live is moving to this branch ('' is the chat's); undefined when still. */
  moving?: string;
  pushing: boolean;
  committing: boolean;
  /** What the last push said. */
  note: PushNote | null;
  /** Its app is the one in the frame. */
  shown: boolean;
  onRun: () => void;
  onStop: () => void;
  onPreview: (url: string) => void;
  selectable: boolean;
  selected: boolean;
  onSelect: () => void;
  repo: WorkspaceRepoState;
  git: RepoGit | null;
  disabled: boolean;
  canPush: boolean;
  canPushMain: boolean;
  onBranch: (branch: string | null) => void;
  onCommit: () => void;
  onPush: () => void;
  onPushMain: () => void;
}) {
  const failed = !pending && !!app && !!app.failed;
  const starting = !failed && (pending || (!!app && app.running && app.ready === false));
  const ready = !pending && !!app && app.running && app.ready !== false && !app.failed;
  const crashed = !pending && !!app && !app.running && !app.failed;
  const switching = moving !== undefined;
  // Started apps keep their branch: the picker is fixed until the app stops.
  // Failed keeps the process (dotnet watch) so a fix can hot-reload.
  const pinned = starting || ready || failed;
  const working = starting || switching || pushing || committing;
  return (
    <div className={`px-3 py-2 ${selected ? 'bg-brand-accent/5' : ''}`}>
      <div className="flex items-center gap-3">
        {selectable && <SelectBox checked={selected} onChange={onSelect} label={`Select ${shortRepo(repo.name)}`} />}
        <span className="text-[13px] text-brand-text min-w-[150px] inline-flex items-center gap-2">
          <span className="w-3 h-3 inline-flex items-center justify-center">
            {working
              ? <Loader2 size={12} className="animate-spin text-brand-violet" />
              : <span className={`w-1.5 h-1.5 rounded-full ${ready ? 'bg-brand-success'
                : (crashed || failed) ? 'bg-brand-danger' : 'bg-white/20'}`} />}
          </span>
          {shortRepo(repo.name)}
        </span>
        <span title={pinned ? 'Running on this branch. Stop it to pick another.' : undefined}>
          {switching ? (
            // The branch just picked, held in place until the move lands.
            <code className="inline-flex items-center h-8 px-2.5 rounded-lg border border-brand-accent/50 text-[12px] text-brand-text">
              {moving || "the chat's branch"}
            </code>
          ) : git
            ? <ViewPicker repo={git} view="live" label={false} disabled={disabled || pinned} onPick={onBranch} />
            : <code className="text-[12px] text-brand-mute">{repo.branch}</code>}
        </span>
        {repo.dirty && !pushing && !committing && <span className="text-[11.5px] text-amber-300">uncommitted</span>}
        {switching ? (
          <span className="ev-shimmer text-[11.5px]">switching…</span>
        ) : committing ? (
          <span className="ev-shimmer text-[11.5px]">committing…</span>
        ) : pushing ? (
          <span className="ev-shimmer text-[11.5px]">{repo.dirty ? 'committing and pushing…' : 'pushing…'}</span>
        ) : starting ? (
          <span className="ev-shimmer text-[11.5px] max-w-[220px] truncate" title={app?.log || undefined}>
            {startPhase(pending, app?.log)}
          </span>
        ) : note?.ok ? (
          <span className="ev-pop text-[11.5px] text-brand-success">{note.text}</span>
        ) : null}
        {failed && (
          <span className="text-[11.5px] text-brand-danger max-w-[280px] truncate" title={app?.log || undefined}>
            failed — chat is fixing
          </span>
        )}
        {crashed && (
          <span className="text-[11.5px] text-brand-danger max-w-[220px] truncate" title={app?.log || undefined}>
            stopped
          </span>
        )}
        <span className="ml-auto" />
        {ready && app?.native_url && <OnPhone app={app} projectId={projectId} />}
        {ready && app?.url && (
          <button
            type="button"
            onClick={() => onPreview(app.url!)}
            className={`ev-pop inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[12px] border transition-colors ${shown
              ? 'border-brand-accent/60 bg-brand-accent/15 text-brand-text'
              : 'border-brand-border text-brand-text hover:border-brand-accent/60 hover:bg-brand-accent/10'}`}
            title={shown ? 'In the frame above' : 'Show this app in the frame above'}
          >
            {app.device === 'phone' ? <Smartphone size={12} /> : <Eye size={12} />}
            {shown ? 'Previewing' : 'Preview'}
          </button>
        )}
        {pinned ? (
          <>
            <Button size="sm" variant="ghost" disabled={disabled || pending} onClick={onRun} title="Restart this app">
              <RotateCw size={11} className="mr-1" /> Restart
            </Button>
            <Button size="sm" variant="ghost" disabled={disabled || pending} onClick={onStop} title="Stop this app">
              <Square size={10} className="mr-1" /> Stop
            </Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={onRun}
                  title={crashed ? 'It stopped; start it again' : 'Start this app in Live'}>
            <Play size={11} className="mr-1" /> {crashed ? 'Run again' : 'Run'}
          </Button>
        )}
        {repo.dirty && (
          <Button size="sm" variant="ghost" disabled={disabled || committing} onClick={onCommit}
                  title="Commit uncommitted edits (without pushing)">
            <GitCommitHorizontal size={11} className="mr-1" /> Commit
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={disabled || !repo.sha || !canPush} onClick={onPush}
                title={canPush ? `Push ${repo.branch}` : 'Your team may not push on this project'}>
          <Upload size={11} className="mr-1" /> Push
        </Button>
        {canPushMain && (
          <Button size="sm" variant="ghost" disabled={disabled || !repo.sha} onClick={onPushMain}
                  title="Fast-forward the default branch to this branch">
            Push to main
          </Button>
        )}
      </div>
      {(logBucket || app?.log) && (
        <div className="mt-1.5 pl-6 pr-1">
          <ServiceLogRow bucket={logBucket} fallback={app?.log} />
        </div>
      )}
      {note && !note.ok && (
        // A refusal is read in full and stays until dismissed.
        <div className="ev-pop mt-1.5 ml-6 flex items-start gap-2 text-[11.5px] text-brand-danger">
          <p className="flex-1 break-words">Push failed: {note.text}</p>
          <button type="button" onClick={onDismissNote} title="Dismiss"
                  className="text-brand-mute hover:text-brand-text">×</button>
        </div>
      )}
    </div>
  );
}

/** A few words for where a starting app is; the full log line is its tooltip. */
type PushNote = { ok: boolean; text: string };

function startPhase(pending: boolean, log?: string): string {
  if (pending) return 'starting…';
  const line = (log ?? '').toLowerCase();
  if (/npm (warn|install)|added \d+ packages|pip|uv |resolving|downloading/.test(line)) return 'installing…';
  if (/tunnel|ngrok/.test(line)) return 'opening tunnel…';
  if (/metro|bundl|export|compil|build/.test(line)) return 'building…';
  return 'starting…';
}

/** Compact horizontal service strip above the iframe (no logs — logs live in RepoLine below). */
function PreviewApps({
  apps,
  repos,
  shown,
  onShow,
}: {
  apps: PreviewApp[];
  repos: string[];
  shown: string;
  onShow: (url: string) => void;
}) {
  const frontends = apps.filter((a) => a.url);
  const backends = apps.filter((a) => !a.url);
  const absent = repos.filter((r) => !apps.some((a) => a.repo === r));
  if (apps.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px]">
      {frontends.length > 0 && (
        <div className="inline-flex rounded-md border border-brand-border overflow-hidden">
          {frontends.map((app) => (
            <button
              key={app.repo}
              type="button"
              onClick={() => onShow(app.url!)}
              className={
                'px-3 py-1 inline-flex items-center gap-2 ' +
                (app.url === shown ? 'bg-brand-panel text-brand-text' : 'text-brand-mute hover:text-brand-text')
              }
            >
              <Dot status={appStatus(app)} />
              {app.device === 'phone' && <Smartphone size={12} aria-label="mobile app" />}
              {shortRepo(app.repo)}
              {app.branch && <code className="text-[11.5px] text-brand-mute">{app.branch}</code>}
            </button>
          ))}
        </div>
      )}
      {(backends.length > 0 || absent.length > 0) && (
        <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-brand-mute">
          <span className="text-[11.5px] uppercase tracking-wide">API</span>
          {backends.map((app) => (
            <span
              key={app.repo}
              className="inline-flex items-center gap-1.5"
              title={[shortRepo(app.repo), app.branch, STATUS_LABEL[appStatus(app)]]
                .filter(Boolean).join(' · ')}
            >
              <Dot status={appStatus(app)} />
              {shortRepo(app.repo)}
            </span>
          ))}
          {absent.map((repo) => (
            <span
              key={repo}
              className="inline-flex items-center gap-1.5 opacity-70"
              title={`${shortRepo(repo)} · ${STATUS_LABEL.absent}`}
            >
              <Dot status="absent" />
              {shortRepo(repo)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

type AppStatus = 'ready' | 'starting' | 'failed' | 'stopped' | 'absent';

const STATUS_LABEL: Record<AppStatus, string> = {
  ready: 'running',
  starting: 'starting (installing or building)',
  failed: 'failed (compile/start error — chat is fixing)',
  stopped: 'stopped',
  absent: 'not started in Live (no web app or API Évariste can run)',
};

function appStatus(app: PreviewApp): AppStatus {
  if (app.failed) return 'failed';
  if (!app.running) return 'stopped';
  return app.ready === false ? 'starting' : 'ready';
}

function Dot({ status }: { status: AppStatus }) {
  const tone = {
    ready: 'bg-emerald-400',
    starting: 'bg-amber-400 animate-pulse',
    failed: 'bg-brand-danger',
    stopped: 'bg-brand-danger',
    absent: 'bg-brand-mute/50',
  }[status];
  return (
    <span className={'inline-block w-1.5 h-1.5 rounded-full shrink-0 ' + tone} title={STATUS_LABEL[status]} />
  );
}

function shortRepo(repo: string): string {
  return repo.split('/').pop() ?? repo;
}
