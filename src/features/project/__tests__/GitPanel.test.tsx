import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GitState, Repo } from '@evariste/ui-core/api/client';
import { GitPanel } from '@evariste/ui-core/features/project/GitPanel';

const mockSwitchTo = vi.fn(async () => ({ ok: true, repos: [] }));
const mockLoad = vi.fn(async () => {});
const mockShow = vi.fn(async () => {});
const mockCommit = vi.fn(async () => ({ ok: true, repos: [] }));
const mockPush = vi.fn(async () => ({ ok: true, repos: [] }));
const mockPull = vi.fn(async () => ({ ok: true, repos: [] }));
const mockDiscard = vi.fn(async () => ({ ok: true, repos: [] }));
const mockClearResult = vi.fn();

const MOCK_GIT_STATE: GitState = {
  graph_version: 'v1',
  repos: [
    {
      repo: 'org/evariste-backend',
      current: 'main',
      default: 'main',
      sha: 'abc1234567890',
      dirty: false,
      changes: [],
      fetched_at: Math.floor(Date.now() / 1000) - 30,
      graph: { branch: 'main', sha: 'abc1234567890', source: 'checkout' },
      preview: { branch: 'main', sha: 'abc1234567890', source: 'checkout' },
      graph_pin: null,
      live_pin: null,
      branches: [
        {
          name: 'main',
          current: true,
          local: true,
          remote: true,
          ahead: 0,
          behind: 0,
          commits: [
            {
              sha: 'abc1234567890',
              subject: 'Add atomic transactions',
              author: 'Cesar',
              at: Math.floor(Date.now() / 1000) - 120,
              evariste: false,
            },
          ],
        },
        {
          name: 'feat/split-routers',
          current: false,
          local: true,
          remote: true,
          ahead: 2,
          behind: 0,
          commits: [
            {
              sha: 'def9876543210',
              subject: 'Split workspace router into preview and environment',
              author: 'Cesar',
              at: Math.floor(Date.now() / 1000) - 60,
              evariste: false,
            },
          ],
        },
      ],
    },
  ],
};

vi.mock('@evariste/ui-core/api/client', () => ({
  useApi: () => ({
    detachRepo: vi.fn(async () => {}),
    attachRepos: vi.fn(async () => {}),
    scanProject: vi.fn(async () => {}),
  }),
}));

vi.mock('@evariste/ui-core/features/project/useGit', async () => {
  const actual = await vi.importActual<typeof import('@evariste/ui-core/features/project/useGit')>(
    '@evariste/ui-core/features/project/useGit',
  );
  return {
    ...actual,
    useGit: () => ({
      state: MOCK_GIT_STATE,
      busy: null,
      error: null,
      result: null,
      load: mockLoad,
      switchTo: mockSwitchTo,
      show: mockShow,
      commit: mockCommit,
      push: mockPush,
      pull: mockPull,
      discard: mockDiscard,
      clearResult: mockClearResult,
    }),
  };
});

const ATTACHED_REPOS: Repo[] = [
  {
    id: 'repo-1',
    project_id: 'proj-git-1',
    name: 'org/evariste-backend',
    provider: 'github',
    provider_repo_id: 'gh-1',
    default_branch: 'main',
    created_at: 1_700_000_000,
    last_scanned_at: null,
    last_scan_version: null,
  },
];

describe('GitPanel', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('starts repos collapsed and expands into a crisp non-SVG branch list with switch confirmation', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <GitPanel
        projectId="proj-git-1"
        projectName="Evariste"
        attached={ATTACHED_REPOS}
        onReposChange={vi.fn()}
      />,
    );

    // Repo summary is visible, while branch list stays collapsed by default.
    expect(screen.getByText('evariste-backend')).toBeInTheDocument();
    expect(screen.queryByText('feat/split-routers')).not.toBeInTheDocument();

    // Expand the repo row.
    await user.click(screen.getByRole('button', { name: /evariste-backend/i }));
    expect(screen.getByText('feat/split-routers')).toBeInTheDocument();

    // Legacy 1000px SVG lane canvas must be gone.
    expect(container.querySelector('svg[viewBox^="0 0 1000"]')).toBeNull();

    // Click the secondary branch to open inline switch confirmation and confirm.
    await user.click(screen.getByRole('button', { name: /feat\/split-routers/i }));
    const confirmBtn = screen.getByRole('button', { name: /^Switch$/i });
    await user.click(confirmBtn);

    expect(mockSwitchTo).toHaveBeenCalledWith(
      'feat/split-routers',
      'org/evariste-backend',
      { views: ['chat', 'graph', 'live'] },
    );
  });
});
