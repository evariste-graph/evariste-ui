/**
 * Shared SSE client for Live build logs (one stream per project).
 *
 * EventSource cannot set Authorization, so the session token rides in ``?token=``.
 */
import { useAppAuth } from '../../auth/useAppAuth';
import { useEffect, useState } from 'react';

export type PreviewLogBucket = {
  repo: string;
  kind: string;
  lines: string[];
  running: boolean;
  ready: boolean;
};

type LogEvt = {
  type: 'log' | 'status' | 'idle';
  repo?: string;
  kind?: string;
  line?: string;
  running?: boolean;
  ready?: boolean;
};

const MAX_LINES = 200;

export function usePreviewLogs(projectId: string, active: boolean) {
  const { getToken } = useAppAuth();
  const [buckets, setBuckets] = useState<Record<string, PreviewLogBucket>>({});

  useEffect(() => {
    if (!active || !projectId) return;
    let es: EventSource | null = null;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = async () => {
      const token = await getToken();
      if (cancelled) return;
      if (!token) {
        retry = setTimeout(() => { void connect(); }, 1500);
        return;
      }
      const url =
        `/user/projects/${encodeURIComponent(projectId)}/preview/logs` +
        `?token=${encodeURIComponent(token)}`;
      es = new EventSource(url);
      es.onmessage = (ev) => {
        let raw: LogEvt;
        try {
          raw = JSON.parse(String(ev.data)) as LogEvt;
        } catch {
          return;
        }
        if (raw.type === 'idle' || !raw.repo) return;
        const repo = raw.repo;
        setBuckets((prev) => {
          const cur = prev[repo] ?? {
            repo,
            kind: raw.kind ?? '',
            lines: [],
            running: false,
            ready: false,
          };
          const next: PreviewLogBucket = {
            ...cur,
            kind: raw.kind ?? cur.kind,
            running: raw.running ?? cur.running,
            ready: raw.ready ?? cur.ready,
          };
          if (raw.type === 'log' && raw.line) {
            const lines = [...next.lines, raw.line];
            next.lines = lines.length > MAX_LINES ? lines.slice(-MAX_LINES) : lines;
          }
          return { ...prev, [repo]: next };
        });
      };
      es.onerror = () => {
        es?.close();
        if (!cancelled) retry = setTimeout(() => { void connect(); }, 2000);
      };
    };

    void connect();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      es?.close();
    };
  }, [active, projectId, getToken]);

  return buckets;
}

export function lastLogLine(bucket: PreviewLogBucket | undefined): string {
  if (!bucket || bucket.lines.length === 0) return '';
  return bucket.lines[bucket.lines.length - 1] ?? '';
}
