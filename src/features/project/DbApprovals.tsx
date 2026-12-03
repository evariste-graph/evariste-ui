/**
 * Writes and migrations the chat asked for on a guarded (production)
 * database. Nothing runs until a person clicks Approve here; the server
 * then runs exactly the SQL shown.
 *
 * Sticky above the composer: pending + running only. Rejected cards leave
 * immediately; failed ones stay until Dismiss so the error can be read.
 */
import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Database, Loader2, ShieldAlert, X } from 'lucide-react';

import { useApi, type DbApprovalView } from '../../api/client';
import { Button } from '../../ui/Button';
import { useProjectEvent } from './useProjectActivity';

/** The project's approvals, newest first, kept current by the activity socket. */
export function useDbApprovals(projectId: string | null) {
  const api = useApi();
  const [approvals, setApprovals] = useState<DbApprovalView[]>([]);

  useEffect(() => {
    if (!projectId) return;
    let live = true;
    // Reload only action-needed cards — never rehydrate a pile of old rejected/failed.
    api.listDbApprovals(projectId).then((list) => {
      if (live) setApprovals(list.filter((a) => a.status === 'pending' || a.status === 'approved'));
    }).catch(() => {});
    return () => { live = false; };
  }, [api, projectId]);

  useProjectEvent(projectId, (ev) => {
    if (ev.type !== 'db_approval') return;
    // Rejected / done leave the sticky strip; failed stays until Dismiss.
    if (ev.approval.status === 'rejected' || ev.approval.status === 'done') {
      setApprovals((list) => list.filter((a) => a.id !== ev.approval.id));
      return;
    }
    setApprovals((list) => [ev.approval, ...list.filter((a) => a.id !== ev.approval.id)]);
  });

  const decide = useCallback(async (id: string, approve: boolean) => {
    if (!projectId) return;
    const next = await api.decideDbApproval(projectId, id, approve);
    setApprovals((list) => {
      if (next.status === 'rejected' || next.status === 'done') {
        return list.filter((a) => a.id !== id);
      }
      return list.map((a) => (a.id === id ? next : a));
    });
  }, [api, projectId]);

  const dismiss = useCallback((id: string) => {
    setApprovals((list) => list.filter((a) => a.id !== id));
  }, []);

  return { approvals, decide, dismiss };
}

const STATUS: Record<DbApprovalView['status'], { label: string; tone: string }> = {
  pending: { label: 'Waiting for you', tone: 'text-amber-200 border-amber-400/40 bg-amber-400/10' },
  approved: { label: 'Running…', tone: 'text-sky-200 border-sky-400/40 bg-sky-400/10' },
  done: { label: 'Done', tone: 'text-emerald-200 border-emerald-400/40 bg-emerald-400/10' },
  failed: { label: 'Failed', tone: 'text-red-200 border-red-400/40 bg-red-400/10' },
  rejected: { label: 'Rejected', tone: 'text-brand-mute border-brand-border' },
};

export function DbApprovalCard({ approval: a, onDecide, onDismiss }: {
  approval: DbApprovalView;
  onDecide: (id: string, approve: boolean) => Promise<void>;
  onDismiss?: (id: string) => void;
}) {
  const [open, setOpen] = useState(a.status === 'pending');
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const status = STATUS[a.status];
  const what = a.action === 'migrate'
    ? `Migrate ${a.payload.repo ?? ''}${a.payload.context ? ` (${a.payload.context})` : ''} · ${a.payload.framework ?? ''}`
    : 'Run SQL';

  const act = async (approve: boolean) => {
    setBusy(approve ? 'approve' : 'reject'); setError(null);
    try { await onDecide(a.id, approve); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  };

  return (
    <div className="rounded-lg border border-amber-400/30 bg-[#1f1c17] p-3 space-y-2 text-[12.5px]">
      <div className="flex items-center gap-2 min-w-0">
        <ShieldAlert size={14} className="text-amber-300 flex-shrink-0" />
        <span className="text-brand-text font-medium truncate">{what}</span>
        <span className="inline-flex items-center gap-1 text-brand-mute flex-shrink-0">
          <Database size={11} /> {a.database}{a.kind ? ` · ${a.kind}` : ''}
        </span>
        <span className={`ml-auto h-6 px-2 inline-flex items-center rounded-full border text-[11px] ${status.tone}`}>
          {a.status === 'approved' && <Loader2 size={11} className="animate-spin mr-1" />}
          {status.label}
        </span>
      </div>
      {a.reason && <p className="text-brand-mute">{a.reason}</p>}
      <button type="button" onClick={() => setOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[11.5px] text-brand-mute hover:text-brand-text">
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        {a.sql ? `The SQL that will run (${a.sql.split('\n').length} lines)` : 'The command that will run'}
      </button>
      {open && (
        <pre className="max-h-64 overflow-auto rounded bg-black/40 p-2 text-[11.5px] font-mono text-brand-text whitespace-pre-wrap">
          {a.sql ?? a.payload.command}
        </pre>
      )}
      {a.result && (
        <p className={a.result.ok ? 'text-emerald-300' : 'text-red-300'}>
          {a.result.error ?? a.result.summary ?? (a.result.ok ? 'Done.' : 'Failed.')}
        </p>
      )}
      {a.result?.output && !a.result.ok && (
        <pre className="max-h-40 overflow-auto rounded bg-black/40 p-2 text-[11px] font-mono text-brand-mute whitespace-pre-wrap">
          {a.result.output}
        </pre>
      )}
      {error && <p className="text-brand-danger">{error}</p>}
      {a.status === 'pending' && (
        <div className="flex gap-2 justify-end">
          <Button size="sm" variant="ghost" loading={busy === 'reject'} disabled={busy !== null}
                  onClick={() => void act(false)}>
            <X size={13} /> Reject
          </Button>
          <Button size="sm" variant="primary" loading={busy === 'approve'} disabled={busy !== null}
                  onClick={() => void act(true)}>
            <Check size={13} /> Approve and run
          </Button>
        </div>
      )}
      {a.status === 'failed' && onDismiss && (
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" onClick={() => onDismiss(a.id)}>
            <X size={13} /> Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}

/** Sticky strip above the composer — action needed or running, not history. */
export function PendingDbApprovals({ projectId }: { projectId: string }) {
  const { approvals, decide, dismiss } = useDbApprovals(projectId);
  const sticky = approvals.filter((a) =>
    a.status === 'pending' || a.status === 'approved' || a.status === 'failed');
  if (sticky.length === 0) return null;
  return (
    <div className="space-y-2">
      {sticky.map((a) => (
        <DbApprovalCard key={a.id} approval={a} onDecide={decide} onDismiss={dismiss} />
      ))}
    </div>
  );
}
