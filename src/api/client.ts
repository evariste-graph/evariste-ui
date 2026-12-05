/** Thin typed-fetch wrappers over the backend API. */
import { useAppAuth } from '../auth/useAppAuth';
import { useCallback, useMemo } from 'react';

// Types live in ``./types.ts`` so this file's graph node stays focused on the HTTP call sites (which is what.
export type {
  AccessLevel, AccountInvite, AccountPerson, AgentFlag, ApiKey, ArchCluster, ArchDatabase,
  ArchEdge, ArchField, ArchLayer, ArchitectureView, AskMessage, AskRequest, AskResponse,
  AuditChain, AuditEntry, AuditPage, AuditReport, BillingStatus, ChatFile, CommitRow,
  DatabaseCatalogEntry, DatabaseCatalogsView, DatabaseDiscoverItem, DatabaseFromCatalog,
  DatabaseImportItem, DatabasesDiscoverView, DatabasesView, DatabaseTestResult, DatabaseUpsert,
  DatabaseView, DataEnvironmentMode, DataEnvironmentTarget, DataEnvironmentUpdate,
  DataEnvironmentView, DataKind, DataPlanRule, DataSource, DbApprovalView, DbBinding, DbEngine,
  DbPolicy, Development, EditRow, EnvironmentApp, EnvironmentVar, EnvironmentView, GitBranch,
  GitCheck, GitCommit, GitMoveResult, GitPr, GitSide, GitState, GitView, GrantRole, GraphEdge,
  GraphNode, HostedModel, InstallHint, Integration, IntegrationProvider, InviteSent,
  KnowledgeCodeNode, KnowledgeConcept, KnowledgeConceptKind, KnowledgeFactEdge,
  KnowledgeGraphStats, KnowledgeGraphView, KnowledgeStats, LLMProvider, Me, MemberRights,
  MintedKey, ModelUsage, MyAccess, NodeDetail, PeopleView, PersonGrant, Profile, ProfilePatch,
  Project, ProjectAccess, ProjectDetail, ProjectGraph, ProjectInvite, ProjectMemberAdded,
  ProjectPerson, ProviderRepo, ProviderReposResponse, Repo, RepoGit, RescanRepoRow,
  RescanResponse, RuntimeEntry, RuntimesView, SavingsDay, SavingsHistory, SavingsLogRow,
  SpendingReport, SpendMonth, SqlResult, TestDbMode, TestDbView, TestTable, TurnRouting,
  UsageDay, UsageReport, UsageSource,
} from './types';

import type {
  AccountInvite, AgentFlag, ApiKey, ArchitectureView, AskRequest, AskResponse, AuditPage,
  AuditReport, BillingStatus, BranchList, ChatFile, ChatTurnState, DatabaseCatalogsView,
  DatabaseFromCatalog, DatabaseImportItem, DatabasesDiscoverView, DatabasesView, DatabaseUpsert,
  DatabaseView, DataEnvironmentUpdate, DataEnvironmentView, DbApprovalView, Development,
  EnvironmentView, FileList, GitMoveResult, GitState, GitView, HostedModel, InstallHint,
  Integration, InviteSent, KnowledgeGraphView, Me, MemberRights, MintedKey, NodeDetail,
  PeopleView, Profile, ProfilePatch, Project, ProjectAccess, ProjectDetail, ProjectGraph,
  ProjectInvite, ProjectMemberAdded, Repo, RescanResponse, RuntimesView, SavingsHistory,
  SavingsLogRow, SpendingReport, SqlResult, TestDbMode, TestDbView, UsageReport, WorkspaceState,
} from './types';

// Private helpers — same auth + error handling logic as the old ``request``, split out so each endpoint.

/** Builds the request headers for an authed JSON call. */
function _headers(token: string, extra?: HeadersInit): HeadersInit {
  return {
    'Content-Type': 'application/json',
    'X-Client-Rev': '4a91c1fa',
    ...(extra ?? {}),
    Authorization: `Bearer ${token}`,
  };
}

/** Shared error-plus-JSON unwrapping. */
async function _handle<T>(resp: Response): Promise<T> {
  if (!resp.ok) {
    // FastAPI's convention: non-2xx bodies are JSON of the form ``{ "detail": "..." }``.
    let detail: string | undefined;
    try {
      const body = (await resp.json()) as { detail?: string };
      detail = body?.detail;
    } catch {
      /* body wasn't JSON — fall through to status-only message */
    }
    throw new Error(
      `API ${resp.status} ${resp.statusText}` +
        (detail ? ` — ${detail}` : ''),
    );
  }
  if (resp.status === 204) return undefined as unknown as T;
  return (await resp.json()) as T;
}

// Public hook: one typed function per endpoint.

/** ``useApi`` returns a stable object of endpoint-shaped functions, each closed over the current workspace. */
export function useApi() {
  const { getToken } = useAppAuth();

  const token = useCallback(async (): Promise<string> => {
    const t = await getToken();
    if (!t) {
      throw new Error('useApi: no session token available');
    }
    return t;
  }, [getToken]);

  return useMemo(() => {
    const hdrs = async (extra?: HeadersInit) => _headers(await token(), extra);
    return {
      async getMe(): Promise<Me> {
        return _handle<Me>(await fetch('/user/me', { headers: await hdrs() }));
      },

      async listKeys(): Promise<ApiKey[]> {
        return _handle<ApiKey[]>(await fetch('/user/keys', { headers: await hdrs() }));
      },

      async mintKey(label: string | null): Promise<MintedKey> {
        return _handle<MintedKey>(
          await fetch('/user/keys', { method: 'POST', headers: await hdrs(), body: JSON.stringify({ label }) }),
        );
      },

      async revokeKey(fingerprint: string): Promise<{ ok: boolean }> {
        return _handle<{ ok: boolean }>(
          await fetch('/user/keys/revoke', { method: 'POST', headers: await hdrs(), body: JSON.stringify({ fingerprint }) }),
        );
      },

      async getInstallHint(): Promise<InstallHint> {
        return _handle<InstallHint>(await fetch('/user/install-hint', { headers: await hdrs() }));
      },

      async getProfile(): Promise<Profile> {
        return _handle<Profile>(await fetch('/user/account/profile', { headers: await hdrs() }));
      },

      async updateProfile(patch: ProfilePatch): Promise<Profile> {
        return _handle<Profile>(
          await fetch('/user/account/profile', { method: 'PATCH', headers: await hdrs(), body: JSON.stringify(patch) }),
        );
      },

      async getUsage(days: number): Promise<UsageReport> {
        return _handle<UsageReport>(await fetch(`/user/account/usage?days=${days}`, { headers: await hdrs() }));
      },

      async getSpending(months: number): Promise<SpendingReport> {
        return _handle<SpendingReport>(await fetch(`/user/account/spending?months=${months}`, { headers: await hdrs() }));
      },

      async getBillingStatus(): Promise<BillingStatus> {
        return _handle<BillingStatus>(await fetch('/user/billing/status', { headers: await hdrs() }));
      },

      /** Models Évariste runs on its configured server key. */
      async listHostedModels(): Promise<HostedModel[]> {
        return _handle<HostedModel[]>(await fetch('/user/billing/hosted-models', { headers: await hdrs() }));
      },

      async readLogs(
        before_id: number | null,
        limit = 50,
      ): Promise<AuditPage> {
        const t = await token();
        // The URL is a template literal passed DIRECTLY as the first argument to fetch — do NOT hoist it into an.
        const cursor =
          before_id !== null && before_id !== undefined
            ? `&before_id=${before_id}`
            : '';
        const r = await fetch(
          `/user/logs?limit=${limit}${cursor}`,
          { headers: _headers(t) },
        );
        return _handle<AuditPage>(r);
      },

      async listRepos(): Promise<Repo[]> {
        return _handle<Repo[]>(await fetch('/user/repos', { headers: await hdrs() }));
      },

      async createRepo(body: {
        name: string;
        provider?: string | null;
        provider_repo_id?: string | null;
        default_branch?: string;
        project_id?: string | null;
      }): Promise<Repo> {
        return _handle<Repo>(await fetch('/user/repos', { method: 'POST', headers: await hdrs(), body: JSON.stringify(body) }));
      },

      async deleteRepo(repo_id: string): Promise<void> {
        const t = await token();
        const r = await fetch(`/user/repos/${repo_id}`, {
          method: 'DELETE',
          headers: _headers(t),
        });
        await _handle<unknown>(r);
      },

      async listProjects(): Promise<Project[]> {
        const t = await token();
        const r = await fetch('/user/projects', { headers: _headers(t) });
        return _handle<Project[]>(r);
      },

      async listDevelopments(limit = 8): Promise<Development[]> {
        return _handle<Development[]>(await fetch(`/user/developments?limit=${limit}`, { headers: await hdrs() }));
      },

      async createProject(
        name: string,
        description: string | null,
      ): Promise<Project> {
        return _handle<Project>(
          await fetch('/user/projects', { method: 'POST', headers: await hdrs(), body: JSON.stringify({ name, description }) }),
        );
      },

      async getProject(project_id: string): Promise<ProjectDetail> {
        const t = await token();
        // Template literal interpolation is fine for the fetch URL because Évariste's static_ts visitor rewrites.
        const r = await fetch(
          `/user/projects/${project_id}`,
          { headers: _headers(t) },
        );
        return _handle<ProjectDetail>(r);
      },

      async patchProject(
        project_id: string,
        patch: { name?: string; description?: string | null },
      ): Promise<Project> {
        return _handle<Project>(
          await fetch(`/user/projects/${project_id}`, { method: 'PATCH', headers: await hdrs(), body: JSON.stringify(patch) }),
        );
      },

      async deleteProject(project_id: string): Promise<{ ok: boolean }> {
        return _handle<{ ok: boolean }>(await fetch(`/user/projects/${project_id}`, { method: 'DELETE', headers: await hdrs() }));
      },

      async attachRepoToProject(
        project_id: string,
        repo_id: string,
      ): Promise<unknown> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/repos/${repo_id}`,
          { method: 'POST', headers: _headers(t) },
        );
        return _handle(r);
      },

      async detachRepoFromProject(
        project_id: string,
        repo_id: string,
      ): Promise<unknown> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/repos/${repo_id}`,
          { method: 'DELETE', headers: _headers(t) },
        );
        return _handle(r);
      },

      async getProjectFlags(project_id: string): Promise<AgentFlag[]> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/flags`,
          { headers: _headers(t) },
        );
        return _handle<AgentFlag[]>(r);
      },

      async getProjectAudit(project_id: string): Promise<AuditReport> {
        return _handle<AuditReport>(
          await fetch(`/user/projects/${project_id}/audit?template=orm_api_db_front`, { headers: await hdrs() },),
        );
      },

      async getProjectArchitecture(project_id: string): Promise<ArchitectureView> {
        return _handle<ArchitectureView>(await fetch(`/user/projects/${project_id}/architecture`, { headers: await hdrs() },));
      },

      async getProjectKnowledge(project_id: string): Promise<KnowledgeGraphView> {
        return _handle<KnowledgeGraphView>(await fetch(`/user/projects/${project_id}/knowledge`, { headers: await hdrs() },));
      },

      async getTestDb(project_id: string): Promise<TestDbView> {
        return _handle<TestDbView>(await fetch(`/user/projects/${project_id}/test-db`, { headers: await hdrs() }));
      },

      async generateTestDb(project_id: string): Promise<TestDbView> {
        return _handle<TestDbView>(
          await fetch(`/user/projects/${project_id}/test-db/generate`, { method: 'POST', headers: await hdrs() }),
        );
      },

      /** ``env`` replaces the saved variables; omit it to only switch mode. */
      async getDataEnvironment(project_id: string): Promise<DataEnvironmentView> {
        return _handle<DataEnvironmentView>(await fetch(`/user/projects/${project_id}/data-environment`, { headers: await hdrs() }));
      },

      async putDataEnvironment(
        project_id: string,
        body: DataEnvironmentUpdate | string,
      ): Promise<DataEnvironmentView> {
        const t = await token();
        const payload: DataEnvironmentUpdate = typeof body === 'string' ? { brief: body } : body;
        const r = await fetch(`/user/projects/${project_id}/data-environment`, {
          method: 'PUT',
          headers: _headers(t),
          body: JSON.stringify(payload),
        });
        return _handle<DataEnvironmentView>(r);
      },

      async getRuntimes(project_id: string): Promise<RuntimesView> {
        return _handle<RuntimesView>(await fetch(`/user/projects/${project_id}/runtimes`, { headers: await hdrs() }));
      },

      async putRuntimes(project_id: string, versions: Record<string, string>): Promise<RuntimesView> {
        return _handle<RuntimesView>(
          await fetch(`/user/projects/${project_id}/runtimes`, { method: 'PUT', headers: await hdrs(), body: JSON.stringify({ versions }) }),
        );
      },

      async listDatabases(project_id: string): Promise<DatabasesView> {
        return _handle<DatabasesView>(await fetch(`/user/projects/${project_id}/databases`, { headers: await hdrs() }));
      },

      async discoverDatabases(project_id: string): Promise<DatabasesDiscoverView> {
        return _handle<DatabasesDiscoverView>(
          await fetch(`/user/projects/${project_id}/databases/discover`, { headers: await hdrs() }),
        );
      },

      async importDatabases(project_id: string, items: DatabaseImportItem[]): Promise<DatabasesView> {
        return _handle<DatabasesView>(
          await fetch(`/user/projects/${project_id}/databases/import`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ items }) }),
        );
      },

      async listDatabaseCatalogs(project_id: string, database_id: string): Promise<DatabaseCatalogsView> {
        return _handle<DatabaseCatalogsView>(
          await fetch(`/user/projects/${project_id}/databases/${database_id}/catalogs`, { headers: await hdrs() }),
        );
      },

      async importDatabaseCatalog(
        project_id: string, database_id: string, body: DatabaseFromCatalog,
      ): Promise<DatabaseView> {
        return _handle<DatabaseView>(
          await fetch(`/user/projects/${project_id}/databases/${database_id}/catalogs`, { method: 'POST', headers: await hdrs(), body: JSON.stringify(body) }),
        );
      },

      /** ``database_id`` edits that database; without it a new one is sealed. */
      async saveDatabase(project_id: string, body: DatabaseUpsert, database_id?: string): Promise<DatabaseView> {
        const t = await token();
        const r = database_id
          ? await fetch(`/user/projects/${project_id}/databases/${database_id}`, {
              method: 'PUT',
              headers: _headers(t),
              body: JSON.stringify(body),
            })
          : await fetch(`/user/projects/${project_id}/databases`, {
              method: 'POST',
              headers: _headers(t),
              body: JSON.stringify(body),
            });
        return _handle<DatabaseView>(r);
      },

      async deleteDatabase(project_id: string, database_id: string): Promise<void> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/databases/${database_id}`, {
          method: 'DELETE', headers: _headers(t),
        });
        await _handle<unknown>(r);
      },

      /** Throws ``API 409`` when the SQL changes a guarded database and ``confirm`` is false. */
      async runDatabaseSql(project_id: string, database_id: string, sql: string,
                           confirm = false): Promise<SqlResult> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/databases/${database_id}/sql`, {
          method: 'POST', headers: _headers(t), body: JSON.stringify({ sql, confirm }),
        });
        return _handle<SqlResult>(r);
      },

      async listDbApprovals(project_id: string): Promise<DbApprovalView[]> {
        return _handle<DbApprovalView[]>(await fetch(`/user/projects/${project_id}/db-approvals`, { headers: await hdrs() }));
      },

      async decideDbApproval(project_id: string, approval_id: string, approve: boolean): Promise<DbApprovalView> {
        return _handle<DbApprovalView>(
          await fetch(`/user/projects/${project_id}/db-approvals/${approval_id}`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ approve }) }),
        );
      },

      async updateTestDb(
        project_id: string,
        body: { mode: TestDbMode; env?: Record<string, string> },
      ): Promise<TestDbView> {
        return _handle<TestDbView>(
          await fetch(`/user/projects/${project_id}/test-db`, { method: 'PUT', headers: await hdrs(), body: JSON.stringify(body) }),
        );
      },

      async getEnvironment(project_id: string): Promise<EnvironmentView> {
        return _handle<EnvironmentView>(await fetch(`/user/projects/${project_id}/environment`, { headers: await hdrs() }));
      },

      /** Seal a pasted ``.env`` or ``appsettings.json`` for Live previews. */
      async importEnvironment(
        project_id: string,
        body: { content: string; format?: 'auto' | 'env' | 'appsettings'; merge?: boolean },
      ): Promise<EnvironmentView> {
        return _handle<EnvironmentView>(
          await fetch(`/user/projects/${project_id}/environment/import`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ format: 'auto', merge: true, ...body }) }),
        );
      },

      async inferEnvironment(project_id: string): Promise<EnvironmentView> {
        return _handle<EnvironmentView>(
          await fetch(`/user/projects/${project_id}/environment/infer`, { method: 'POST', headers: await hdrs() }),
        );
      },

      /** Set or clear individual sealed Live parameters (DB / API URL overrides). */
      async putEnvironmentVars(
        project_id: string,
        body: { set?: Record<string, string>; unset?: string[] },
      ): Promise<EnvironmentView> {
        return _handle<EnvironmentView>(
          await fetch(`/user/projects/${project_id}/environment/vars`, { method: 'PUT', headers: await hdrs(), body: JSON.stringify({ set: body.set ?? {}, unset: body.unset ?? [] }) }),
        );
      },

      /** Unmasked project parameter values for the Eye / Copy buttons in Environment. */
      async revealEnvironmentVars(project_id: string): Promise<{ values: Record<string, string> }> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/environment/reveal`, { headers: _headers(t) });
        return _handle<{ values: Record<string, string> }>(r);
      },

      async getProjectNode(project_id: string, node_id: string): Promise<NodeDetail> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/node?id=${encodeURIComponent(node_id)}`,
          { headers: _headers(t) },
        );
        return _handle<NodeDetail>(r);
      },

      async getProjectSavingsLog(project_id: string): Promise<SavingsLogRow[]> {
        return _handle<SavingsLogRow[]>(await fetch(`/user/projects/${project_id}/savings/log`, { headers: await hdrs() },));
      },

      async getSavingsHistory(days: number, project_id?: string): Promise<SavingsHistory> {
        const t = await token();
        const q = new URLSearchParams({ days: String(days) });
        if (project_id) q.set('project_id', project_id);
        const r = await fetch(`/user/savings/history?${q}`, { headers: _headers(t) });
        return _handle<SavingsHistory>(r);
      },

      async getProjectGraph(project_id: string): Promise<ProjectGraph> {
        return _handle<ProjectGraph>(await fetch(`/user/projects/${project_id}/graph`, { headers: await hdrs() },));
      },

      async askProject(
        project_id: string,
        body: AskRequest,
      ): Promise<AskResponse> {
        return _handle<AskResponse>(
          await fetch(`/user/projects/${project_id}/ask`, { method: 'POST', headers: await hdrs(), body: JSON.stringify(body) }),
        );
      },

      /** A turn sent with ``turn_id``, as saved so far: its trace while it runs, its answer or error once it ends. */
      async getChatTurn(project_id: string, turn_id: string): Promise<ChatTurnState> {
        return _handle<ChatTurnState>(
          await fetch(`/user/projects/${project_id}/chat/turns/${encodeURIComponent(turn_id)}`, { headers: await hdrs() },),
        );
      },

      async listChatTurns(project_id: string, limit = 100): Promise<ChatTurnState[]> {
        return _handle<ChatTurnState[]>(
          await fetch(`/user/projects/${project_id}/chat/turns?limit=${limit}`, { headers: await hdrs() },),
        );
      },

      async cancelChatTurn(project_id: string, turn_id: string): Promise<ChatTurnState> {
        return _handle<ChatTurnState>(
          await fetch(`/user/projects/${project_id}/chat/turns/${encodeURIComponent(turn_id)}/cancel`, { method: 'POST', headers: await hdrs() },),
        );
      },

      /** ``POST /user/projects/{id}/rescan`` — server-side clone + scan of every attached repo. */
      async rescanProject(project_id: string): Promise<RescanResponse> {
        return _handle<RescanResponse>(await fetch(`/user/projects/${project_id}/rescan`, { method: 'POST', headers: await hdrs() }));
      },

      async getWorkspace(project_id: string): Promise<WorkspaceState> {
        return _handle<WorkspaceState>(await fetch(`/user/projects/${project_id}/workspace`, { headers: await hdrs() },));
      },

      /** Every repo's branches, the remote's as last fetched; ``refresh`` fetches again. */
      async getWorkspaceBranches(project_id: string, refresh = false): Promise<BranchList> {
        return _handle<BranchList>(
          await fetch(`/user/projects/${project_id}/workspace/branches?refresh=${refresh}`, { headers: await hdrs() },),
        );
      },

      /** Checkout files whose path contains ``q``, to join to a turn. */
      /** ``POST /user/projects/{id}/files``: the raw bytes as the body. */
      async uploadChatFile(project_id: string, file: File): Promise<ChatFile> {
        const t = await token();
        const query = new URLSearchParams({ name: file.name });
        const r = await fetch(`/user/projects/${project_id}/files?${query}`, {
          method: 'POST',
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            Authorization: `Bearer ${t}`,
          },
          body: file,
        });
        return _handle<ChatFile>(r);
      },

      async listWorkspaceFiles(project_id: string, q: string): Promise<FileList> {
        const t = await token();
        const query = new URLSearchParams({ q, limit: '40' });
        const r = await fetch(
          `/user/projects/${project_id}/workspace/files?${query}`,
          { headers: _headers(t) },
        );
        return _handle<FileList>(r);
      },

      async revertWorkspace(
        project_id: string,
        repo: string,
        sha: string,
      ): Promise<WorkspaceState> {
        return _handle<WorkspaceState>(
          await fetch(`/user/projects/${project_id}/workspace/revert`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ repo, sha }) },),
        );
      },

      /** ``onto_default``: fast-forward the repo's default branch to the work branch (needs push-to-main on the. */
      async pushWorkspace(
        project_id: string,
        repo?: string,
        onto_default = false,
      ): Promise<{ ok: boolean; repos: { repo: string; ok: boolean; message: string; committed?: boolean }[] }> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/workspace/push`,
          {
            method: 'POST',
            headers: _headers(t),
            body: JSON.stringify({ repo: repo ?? null, onto_default }),
          },
        );
        return _handle(r);
      },

      async getProjectAccess(project_id: string): Promise<ProjectAccess> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/access`, { headers: _headers(t) });
        return _handle<ProjectAccess>(r);
      },

      /** Invite ``body.email`` to this project; emails them when they have no sign-in. */
      async inviteToProject(project_id: string, body: ProjectInvite): Promise<ProjectMemberAdded> {
        return _handle<ProjectMemberAdded>(
          await fetch(`/user/projects/${project_id}/members`, { method: 'POST', headers: await hdrs(), body: JSON.stringify(body) }),
        );
      },

      async changeProjectMember(project_id: string, member_id: string, body: MemberRights): Promise<ProjectAccess> {
        return _handle<ProjectAccess>(
          await fetch(`/user/projects/${project_id}/members/${member_id}`, { method: 'PATCH', headers: await hdrs(), body: JSON.stringify(body) }),
        );
      },

      async removeProjectMember(project_id: string, member_id: string): Promise<ProjectAccess> {
        return _handle<ProjectAccess>(
          await fetch(`/user/projects/${project_id}/members/${member_id}`, { method: 'DELETE', headers: await hdrs() }),
        );
      },

      async listPeople(): Promise<PeopleView> {
        return _handle<PeopleView>(await fetch('/user/people', { headers: await hdrs() }));
      },

      async invitePerson(body: AccountInvite): Promise<InviteSent> {
        return _handle<InviteSent>(await fetch('/user/people', { method: 'POST', headers: await hdrs(), body: JSON.stringify(body) }));
      },

      async resendInvite(email: string): Promise<InviteSent> {
        return _handle<InviteSent>(
          await fetch('/user/people/resend', { method: 'POST', headers: await hdrs(), body: JSON.stringify({ email }) }),
        );
      },

      /** Take ``email`` off every project of the account. */
      async removePerson(email: string): Promise<PeopleView> {
        return _handle<PeopleView>(
          await fetch(`/user/people/${encodeURIComponent(email)}`, { method: 'DELETE', headers: await hdrs() }),
        );
      },

      /** Branches per repo as last fetched, and the branch the chat, the graph and Live are on. */
      async getGit(project_id: string, refresh = false): Promise<GitState> {
        return _handle<GitState>(await fetch(`/user/projects/${project_id}/git?refresh=${refresh}`, { headers: await hdrs() },));
      },

      /** Put ``views`` (default: the chat, the graph and Live) of one repo or all on ``branch``; Évariste then. */
      async gitSwitch(
        project_id: string,
        branch: string,
        repo?: string | null,
        { create = false, views }: { create?: boolean; views?: GitView[] } = {},
      ): Promise<GitMoveResult> {
        return _handle<GitMoveResult>(
          await fetch(`/user/projects/${project_id}/git/switch`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ branch, repo: repo ?? null, create, ...(views ? { views } : {}) }) },),
        );
      },

      /** Show ``branch`` in the graph or in Live, or follow the chat with ``null``. */
      async gitView(
        project_id: string,
        view: 'graph' | 'live',
        branch: string | null,
        repo?: string | null,
      ): Promise<GitMoveResult> {
        return _handle<GitMoveResult>(
          await fetch(`/user/projects/${project_id}/git/view`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ view, branch, repo: repo ?? null }) },),
        );
      },

      /** Bring one repo or all to their remote branch's latest (fast-forward). */
      async gitPull(project_id: string, repo?: string | null): Promise<GitMoveResult> {
        return _handle<GitMoveResult>(
          await fetch(`/user/projects/${project_id}/git/pull`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ repo: repo ?? null }) },),
        );
      },

      /** Commit uncommitted edits in one repo, or every repo when ``repo`` is omitted. */
      async gitCommit(project_id: string, message: string, repo?: string | null): Promise<GitMoveResult> {
        return _handle<GitMoveResult>(
          await fetch(`/user/projects/${project_id}/git/commit`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ message, repo: repo ?? null }) }),
        );
      },

      /** Push the current branch of one repo, or every repo, to origin. */
      async gitPush(project_id: string, repo?: string | null): Promise<GitMoveResult> {
        return _handle<GitMoveResult>(
          await fetch(`/user/projects/${project_id}/git/push`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ repo: repo ?? null }) }),
        );
      },

      /** Throw away uncommitted edits. Tracked files return to HEAD; new files are removed. */
      async gitDiscard(project_id: string, repo?: string | null): Promise<GitMoveResult> {
        return _handle<GitMoveResult>(
          await fetch(`/user/projects/${project_id}/git/discard`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ repo: repo ?? null }) }),
        );
      },

      async startPreview(project_id: string): Promise<WorkspaceState> {
        return _handle<WorkspaceState>(
          await fetch(`/user/projects/${project_id}/preview/start`, { method: 'POST', headers: await hdrs() },),
        );
      },

      /** Start these repos' apps in Live, or restart them; the others keep running. */
      async runPreviewApps(project_id: string, repos: string[]): Promise<WorkspaceState> {
        return _handle<WorkspaceState>(
          await fetch(`/user/projects/${project_id}/preview/run`, { method: 'POST', headers: await hdrs(), body: JSON.stringify({ repos }) },),
        );
      },

      /** Stop the preview, or with ``repos`` only those apps. */
      async stopPreview(project_id: string, repos?: string[]): Promise<WorkspaceState> {
        return _handle<WorkspaceState>(
          await fetch(`/user/projects/${project_id}/preview/stop`, { method: 'POST', headers: await hdrs(), body: repos ? JSON.stringify({ repos }) : undefined }),
        );
      },

      async listIntegrations(): Promise<Integration[]> {
        return _handle<Integration[]>(await fetch('/user/integrations', { headers: await hdrs() }));
      },
    };
  }, [token]);
}
