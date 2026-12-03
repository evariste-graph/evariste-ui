/**
 * Per-service Live build line: one collapsed log under each microservice.
 *
 * Prefer ``LiveServiceRail`` in Workbench; this file keeps the hook re-exports
 * and a tiny expandable log row used inside that rail.
 */
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { lastLogLine, type PreviewLogBucket } from './usePreviewLogs';

export { usePreviewLogs } from './usePreviewLogs';
export type { PreviewLogBucket } from './usePreviewLogs';

/** One-line summary + expandable tail for a single service. */
export function ServiceLogRow({
  bucket,
  fallback,
}: {
  bucket?: PreviewLogBucket;
  fallback?: string;
}) {
  const [open, setOpen] = useState(false);
  const preRef = useRef<HTMLPreElement | null>(null);
  const line = lastLogLine(bucket) || fallback || '';
  const lines = bucket?.lines ?? (fallback ? [fallback] : []);

  useEffect(() => {
    if (open && preRef.current) preRef.current.scrollTop = preRef.current.scrollHeight;
  }, [open, lines.length]);

  if (!line && lines.length === 0) return null;

  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-1.5 text-left text-[11px] text-brand-mute hover:text-brand-text min-w-0"
        title={line}
      >
        {open ? <ChevronDown size={12} className="shrink-0" /> : <ChevronRight size={12} className="shrink-0" />}
        <span className="font-mono truncate">{line || '…'}</span>
      </button>
      {open && lines.length > 0 ? (
        <pre
          ref={preRef}
          className="mt-1 m-0 max-h-36 overflow-auto rounded border border-brand-border/70 bg-black/35 p-2 text-[10.5px] leading-snug font-mono text-brand-mute whitespace-pre-wrap break-all"
        >
          {lines.join('\n')}
        </pre>
      ) : null}
    </div>
  );
}
