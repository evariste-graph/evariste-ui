/** ``/projects/:id`` — Single-Project Local Workspace view. */
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Pencil } from 'lucide-react';

import { useApi, type ProjectDetail as Detail } from '@evariste/ui-core/api/client';
import { lazyWithReload } from '@evariste/ui-core/deployReload';
import { Button } from '@evariste/ui-core/ui/Button';
import { PageHeader } from '@evariste/ui-core/ui/PageHeader';
import { Pill } from '@evariste/ui-core/ui/Pill';
import { EditProjectModal } from '@evariste/ui-core/features/project/EditProjectModal';
import { SavingsChart } from '@evariste/ui-core/features/project/SavingsChart';
import { SavingsLedger } from '@evariste/ui-core/features/project/SavingsLedger';
import { LiveChip } from '@evariste/ui-core/features/project/LiveLink';
import { Workbench } from '@evariste/ui-core/features/project/Workbench';
import { FindingsPanel, OngoingChatsChip } from '@evariste/ui-core/features/project/FindingsPanel';
import { EnvironmentPanel } from '@evariste/ui-core/features/project/EnvironmentPanel';
import { GitPanel } from '@evariste/ui-core/features/project/GitPanel';

const GraphTab = lazyWithReload(() =>
  import('@evariste/ui-core/features/project/ArchitectureMap').then((m) => ({ default: m.GraphTab })),
);

type Tab = 'graph' | 'findings' | 'git' | 'data' | 'live' | 'overview';

const _TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'graph',    label: 'Graph' },
  { id: 'findings', label: 'Findings' },
  { id: 'git',      label: 'Repos & Git' },
  { id: 'data',     label: 'Environment' },
  { id: 'live',     label: 'Live' },
  { id: 'overview', label: 'Overview' },
];

const _MOVED: Record<string, Tab> = {
  repos: 'git',
  audit: 'findings',
  flags: 'findings',
  'test-data': 'data',
};

function asTab(raw: string | null): Tab | undefined {
  if (!raw) return undefined;
  return _MOVED[raw] ?? _TABS.find((t) => t.id === raw)?.id;
}

export function ProjectDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const api = useApi();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tabKey = `ev.project.tab.${id}`;
  const savedTab = asTab(localStorage.getItem(tabKey));
  const [tab, setTabRaw] = useState<Tab>(savedTab ?? 'graph');
  const setTab = useCallback(
    (t: Tab) => {
      localStorage.setItem(tabKey, t);
      setTabRaw(t);
    },
    [tabKey],
  );
  const [liveOpened, setLiveOpened] = useState(savedTab === 'live');
  useEffect(() => {
    if (tab === 'live') setLiveOpened(true);
  }, [tab]);

  useEffect(() => {
    const saved = asTab(localStorage.getItem(`ev.project.tab.${id}`));
    setTabRaw(saved ?? 'graph');
    setLiveOpened(saved === 'live');
  }, [id]);

  const [params] = useSearchParams();
  const [editing, setEditing] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setDetail(await api.getProject(id));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, id]);

  useEffect(() => {
    if (!id) return;
    void refresh();
  }, [id, refresh]);

  const tabParam = params.get('tab');
  useEffect(() => {
    const asked = asTab(tabParam);
    if (asked) setTab(asked);
  }, [tabParam, setTab]);

  if (!id) return <p>Missing project id.</p>;
  if (!detail) {
    return (
      <>
        {error && <p className="text-[13px] text-brand-danger">{error}</p>}
        {!error && <p className="text-[12px] text-brand-mute">Loading…</p>}
      </>
    );
  }

  return (
    <div className="max-w-6xl mx-auto">
      <PageHeader
        title={detail.name}
        subtitle={
          detail.description || (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="italic hover:text-brand-text transition-colors"
            >
              Add a description
            </button>
          )
        }
        actions={
          <div className="flex items-center gap-2">
            <OngoingChatsChip projectId={detail.id} />
            <LiveChip projectId={detail.id} projectName={detail.name} />
            <Button
              variant="ghost"
              size="sm"
              icon={<Pencil size={13} />}
              onClick={() => setEditing(true)}
            >
              Edit
            </Button>
          </div>
        }
      />

      {error && <p className="text-[13px] text-brand-danger mb-3">{error}</p>}

      {editing && (
        <EditProjectModal
          project={detail}
          onClose={() => setEditing(false)}
          onSaved={() => void refresh()}
        />
      )}

      <div className="border-b border-brand-border flex gap-0 mb-5 -mt-2">
        {_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={[
              'relative px-3 h-8 text-[13px] -mb-px',
              'transition-colors',
              tab === t.id ? 'text-brand-text' : 'text-brand-mute hover:text-brand-text',
            ].join(' ')}
          >
            {t.label}
            {tab === t.id && (
              <span className="absolute left-2 right-2 -bottom-px h-0.5 bg-brand-accent" />
            )}
          </button>
        ))}
      </div>

      <div className="animate-fade-up">
        {tab === 'overview' && <Overview detail={detail} projectId={id} />}
        {tab === 'graph' && (
          <Suspense fallback={<p className="text-[12px] text-brand-mute">Loading…</p>}>
            <GraphTab projectId={id} />
          </Suspense>
        )}
        {tab === 'findings' && (
          <Suspense fallback={<p className="text-[12px] text-brand-mute">Loading…</p>}>
            <FindingsPanel projectId={id} />
          </Suspense>
        )}
        {tab === 'git' && (
          <Suspense fallback={<p className="text-[12px] text-brand-mute">Loading…</p>}>
            <GitPanel
              projectId={id}
              projectName={detail.name}
              attached={detail.repos}
              onReposChange={refresh}
            />
          </Suspense>
        )}
        {tab === 'data' && (
          <Suspense fallback={<p className="text-[12px] text-brand-mute">Loading…</p>}>
            <EnvironmentPanel projectId={id} />
          </Suspense>
        )}
      </div>
      {(tab === 'live' || liveOpened) && (
        <div
          className={
            tab === 'live'
              ? 'animate-fade-up'
              : 'fixed left-0 top-0 w-px h-px opacity-0 overflow-hidden pointer-events-none'
          }
          aria-hidden={tab !== 'live'}
        >
          <Suspense fallback={<p className="text-[12px] text-brand-mute">Loading…</p>}>
            <Workbench projectId={id} />
          </Suspense>
        </div>
      )}
    </div>
  );
}

function Overview({ detail, projectId }: { detail: Detail; projectId: string }) {
  return (
    <div className="max-w-3xl">
      <SavingsChart projectId={projectId} />
      <p className="mt-3 text-[11px] text-brand-mute">
        Counted from the token usage your model provider returns, against opening those files.
      </p>
      <SavingsLedger projectId={projectId} />
      <div className="mt-6 pt-4 border-t border-brand-border flex flex-wrap items-center gap-3 text-[11px] text-brand-mute">
        <span>
          {detail.repo_count} {detail.repo_count === 1 ? 'repo' : 'repos'}
        </span>
        {detail.updated_at && (
          <span>updated {new Date(detail.updated_at * 1000).toLocaleDateString()}</span>
        )}
        <span className="ml-auto">Project id</span>
        <code className="font-mono text-brand-text break-all">{detail.id}</code>
        <Pill variant="accent">uuid</Pill>
      </div>
    </div>
  );
}
