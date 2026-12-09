/**
 * Auto-reload any open browser tab after an Évariste deploy.
 *
 * Each deploy restarts the server with a fresh ``boot_id`` on ``/v1/health``
 * and rotates Vite chunk hashes. Without this:
 *   1. ``sessionStorage.getItem('ev.chunk.reload')`` stayed ``'1'`` forever
 *      after the first deploy, so the second deploy crashed into the error boundary.
 *   2. Tabs that did not navigate kept running stale JS after a deploy.
 */
import { lazy, type ComponentType } from 'react';

const RELOAD_KEY = 'ev.chunk.reload';
const COOLDOWN_MS = 10_000;

let initialBootId: string | null = null;
let reloadPending = false;
let preloadFailed = false;

function canReloadNow(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const prev = Number(sessionStorage.getItem(RELOAD_KEY) || '0');
    return !Number.isFinite(prev) || Date.now() - prev > COOLDOWN_MS;
  } catch {
    return true;
  }
}

function markReloaded(): void {
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // Private browsing or quota full; still reload.
  }
}

export function isReloadPending(): boolean {
  return reloadPending;
}

export function isChunkLoadError(err: unknown): boolean {
  if (preloadFailed) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('Unable to preload CSS') ||
    msg.includes('error loading dynamically imported module')
  );
}

/**
 * Handle Vite's ``vite:preloadError`` window event when a hashed JS/CSS chunk
 * 404s after a deploy. Calling ``event.preventDefault()`` makes Vite's preload
 * helper resolve ``import(...)`` to ``undefined`` instead of rejecting, so we
 * record ``preloadFailed`` for ``lazyWithReload`` and start polling ``/v1/health``.
 */
export function handleVitePreloadError(event: Event): void {
  preloadFailed = true;
  event.preventDefault();
  void reloadWhenHealthy();
}

/**
 * Wait until ``/v1/health`` answers 200 OK (so we never reload into a 502
 * mid-deploy), then reload the page.
 */
export async function reloadWhenHealthy(force = false): Promise<void> {
  if (typeof window === 'undefined' || reloadPending) return;
  if (!force && !canReloadNow()) return;
  reloadPending = true;
  markReloaded();
  for (let i = 0; i < 20; i += 1) {
    try {
      const res = await fetch('/v1/health', { cache: 'no-store' });
      if (res.ok) break;
    } catch {
      // Server still restarting; wait a moment.
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  window.location.reload();
}

/**
 * Poll ``/v1/health`` and reload the tab automatically when ``boot_id`` changes
 * (meaning a new deploy just replaced the server).
 */
export async function checkServerDeployReload(): Promise<void> {
  if (typeof window === 'undefined' || reloadPending) return;
  try {
    const res = await fetch('/v1/health', { cache: 'no-store' });
    if (!res.ok) return;
    const data = (await res.json()) as { boot_id?: string };
    if (!data?.boot_id) return;
    if (initialBootId === null) {
      initialBootId = data.boot_id;
      return;
    }
    if (data.boot_id !== initialBootId) {
      initialBootId = data.boot_id;
      markReloaded();
      window.location.reload();
    }
  } catch {
    // Transient network/deploy blip; next check will catch the new boot_id.
  }
}

/**
 * Wrap ``React.lazy`` so a stale chunk hash after a deploy waits for the new
 * server and reloads cleanly instead of throwing into the error boundary.
 */
export function lazyWithReload<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T | undefined }>,
) {
  return lazy(async () => {
    try {
      const mod = await loader();
      if (!mod?.default) {
        throw new Error('Failed to fetch dynamically imported module: empty export');
      }
      return { default: mod.default };
    } catch (err) {
      if (reloadPending) {
        // A deploy reload is already polling /v1/health (e.g. from vite:preloadError);
        // keep Suspense pending instead of throwing into Sentry's ErrorBoundary.
        return await new Promise<{ default: T }>(() => {});
      }
      if (isChunkLoadError(err) && canReloadNow()) {
        await reloadWhenHealthy(true);
        // Never resolves before the browser navigates on reload.
        return await new Promise<{ default: T }>(() => {});
      }
      throw err;
    }
  });
}
