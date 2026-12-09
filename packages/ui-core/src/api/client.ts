/**
 * Thin typed-fetch wrappers over the backend API.
 *
 * Why this file is shaped the way it is (and why it changed in
 * 2026-10):
 * ---------------------------------------------------------------
 * The previous iteration exposed a single generic
 * ``request<T>(path)`` helper that funnelled every call through
 * ``fetch(`${API_BASE}${path}`, …)``.  That read nicely for
 * humans but it broke a hard invariant of Évariste's cross-repo
 * linker: the TypeScript visitor in ``static_ts`` captures HTTP
 * sites by inspecting the *first argument literal* of ``fetch(…)``
 * — it does **not** trace a string identifier back through a
 * wrapping function.  Result: all 8 call sites collapsed to one
 * synthetic site with URL ``{}{}``, which then false-matched
 * every 1-segment backend route.  ``link_frontend_to_backend``
 * emitted 9 edges, all garbage; ``mesh.dangling_http_calls``
 * reported 0 (misleading — the real paths were simply invisible).
 *
 * The fix: one typed function per endpoint, each doing its own
 * ``fetch('/literal/path', …)``.  The call sites are now
 * individually visible to the static linker, which can tell you
 * at scan-time:
 *
 *   * which frontend action targets which backend route,
 *   * which frontend fetches don't match any backend route
 *     (= drift candidates), and
 *   * which backend routes have zero frontend callers
 *     (= dead API surface).
 *
 * We also dropped the ``${API_BASE}`` prefix.  Both dev (Vite
 * proxy forwards ``/user/*`` + ``/v1/*`` → :8787) and prod (one
 * FastAPI serves ``/app/*`` + ``/user/*`` from the same origin)
 * resolve relative URLs correctly.  ``VITE_API_BASE`` is kept in
 * ``env.ts`` as a documented escape hatch for cross-domain hosting
 * but is no longer threaded into the fetch sites.
 *
 * TypeScript patterns used below:
 * ---------------------------------------------------------------
 *   * ``type X = {…}`` — purely compile-time type alias.  Erased
 *     from the emitted JS; zero runtime cost.
 *   * ``async function`` always returns a ``Promise<T>`` and
 *     ``await`` unwraps it; the explicit ``: Promise<Me>`` return
 *     is there for editor hover and docs.
 *   * ``useCallback(fn, deps)`` — React memo: same function
 *     identity across renders as long as ``deps`` are stable.
 *     Critical for passing these functions as ``useEffect`` deps
 *     without triggering infinite re-renders.
 *   * ``useMemo(() => obj, deps)`` — same idea but for an object
 *     literal.  The returned API bag is stable across renders.
 */
import { useCallback, useMemo } from 'react';
import { useCoreHost } from '../ports';

// Types live in ``./types.ts`` so this file's graph node stays
// focused on the HTTP call sites (which is what Évariste's
// cross-service linker inspects).  ``export type { … } from`` is
// a type-only re-export: at build time the whole statement is
// erased, so this doesn't bloat the emitted bundle.
export type {
  AgentFlag,
  ArchCluster,
  ArchDatabase,
  ArchEdge,
  ArchField,
  ArchLayer,
  ArchitectureView,
  NodeDetail,
  Profile,
  ProfilePatch,
  UsageSource,
  ModelUsage,
  UsageDay,
  EditRow,
  CommitRow,
  UsageReport,
  SpendMonth,
  SpendingReport,
  PlanInfo,
  InvoiceRow,
  InvoiceList,
  ChatFile,
  SavingsLogRow,
  SavingsDay,
  SavingsHistory,
  KnowledgeStats,
  KnowledgeConceptKind,
  KnowledgeConcept,
  KnowledgeFactEdge,
  KnowledgeCodeNode,
  KnowledgeGraphStats,
  KnowledgeGraphView,
  AuditChain,
  AuditReport,
  ApiKey,
  AuditEntry,
  AuditPage,
  AdminAccount,
  BillingStatus,
  CursorModel,
  HostedModel,
  Development,
  InstallHint,
  Me,
  MintedKey,
  Project,
  ProjectDetail,
  ProjectGraph,
  GraphNode,
  GraphEdge,
  Repo,
  AskRequest,
  AskResponse,
  AskMessage,
  LLMProvider,
  Integration,
  IntegrationProvider,
  GitIntegrationProvider,
  SentryOrg,
  SentryConnectResponse,
  SentryFeedbackItem,
  SentryFeedbackResponse,
  ProviderRepo,
  ProviderReposResponse,
  RescanRepoRow,
  RescanResponse,
  EnvironmentApp,
  EnvironmentVar,
  EnvironmentView,
  FlyDeployItem,
  FlyDeployResult,
  DataEnvironmentUpdate,
  DataEnvironmentView,
  DataKind,
  DataPlanRule,
  DataSource,
  RuntimeEntry,
  RuntimesView,
  DatabaseCatalogsView,
  DatabaseDiscoverItem,
  DatabaseFromCatalog,
  DatabaseImportItem,
  DatabasesDiscoverView,
  DatabasesView,
  DatabaseUpsert,
  DatabaseView,
  DbApprovalView,
  DbBinding,
  DbEngine,
  DbPolicy,
  SqlResult,
  TestDbMode,
  TestDbView,
  TestTable,
  GitBranch,
  GitCheck,
  GitCommit,
  GitMoveResult,
  GitSide,
  GitState,
  GitView,
  RepoGit,
  AccessLevel,
  AccountInvite,
  AccountPerson,
  GrantRole,
  InviteSent,
  MemberRights,
  MyAccess,
  PeopleView,
  PersonGrant,
  ProjectAccess,
  ProjectInvite,
  ProjectMemberAdded,
  ProjectPerson,
  TurnRouting,
} from './types';

import type {
  AgentFlag,
  ArchitectureView,
  NodeDetail,
  Profile,
  ProfilePatch,
  UsageReport,
  SpendingReport,
  PlanInfo,
  InvoiceList,
  ChatFile,
  SavingsLogRow,
  SavingsHistory,
  AuditReport,
  KnowledgeGraphView,
  ApiKey,
  AskRequest,
  AskResponse,
  ChatTurnState,
  AuditPage,
  AdminAccount,
  BillingStatus,
  BranchList,
  CursorModel,
  HostedModel,
  FileList,
  GitMoveResult,
  GitState,
  GitView,
  Development,
  Integration,
  IntegrationProvider,
  SentryConnectResponse,
  SentryFeedbackResponse,
  InstallHint,
  Me,
  MintedKey,
  OAuthStart,
  Project,
  ProjectDetail,
  ProjectGraph,
  ProviderReposResponse,
  RescanResponse,
  Repo,
  EnvironmentView,
  FlyDeployResult,
  DataEnvironmentUpdate,
  DataEnvironmentView,
  RuntimesView,
  DatabaseCatalogsView,
  DatabaseFromCatalog,
  DatabaseImportItem,
  DatabasesDiscoverView,
  DatabasesView,
  DatabaseUpsert,
  DatabaseView,
  DbApprovalView,
  SqlResult,
  TestDbMode,
  TestDbView,
  WorkspaceState,
  AccountInvite,
  InviteSent,
  MemberRights,
  PeopleView,
  ProjectAccess,
  ProjectInvite,
  ProjectMemberAdded,
} from './types';

// ---------------------------------------------------------------------------
// Private helpers — same auth + error handling logic as the old
// ``request``, split out so each endpoint function can share them
// without hiding its ``fetch`` behind another wrapper.
// ---------------------------------------------------------------------------

/**
 * Builds the request headers for an authed JSON call.  Kept as a
 * pure synchronous function (no fetch, no await) so the eventual
 * ``fetch(…)`` call site stays the ONE place network traffic lives
 * — easier to read, and easier for the static linker to classify.
 */
function _headers(token: string | null, extra?: HeadersInit): HeadersInit {
  return {
    'Content-Type': 'application/json',
    'X-Client-Rev': '4a91c1fa',
    ...(extra ?? {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/**
 * Shared error-plus-JSON unwrapping.  Returns the parsed body on
 * 2xx, throws a human-readable Error on anything else.  ``204 No
 * Content`` returns ``undefined`` cast to ``T`` — callers that
 * type the return as ``void`` won't notice.
 */
async function _handle<T>(resp: Response): Promise<T> {
  if (!resp.ok) {
    // FastAPI's convention: non-2xx bodies are JSON of the form
    // ``{ "detail": "..." }``.  Try to surface that; fall back to
    // the status line if the body is empty / not JSON.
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

// ---------------------------------------------------------------------------
// Public hook: one typed function per endpoint.
// ---------------------------------------------------------------------------

/**
 * ``useApi`` returns a stable object of endpoint-shaped functions,
 * each closed over the current Clerk ``getToken``.  Example:
 *
 *     const api = useApi();
 *     const me  = await api.getMe();
 *     const ks  = await api.listKeys();
 *
 * Why a hook (not module-level fns): ``getToken()`` is bound to
 * Clerk's React context — it has to run inside a render tree.
 * ``useMemo`` keeps the returned bag identity-stable across
 * renders so passing ``api.listKeys`` as a ``useEffect`` dep
 * doesn't trigger a refetch every render.
 */
export function useApi() {
  const { getToken, requiresAuth } = useCoreHost();

  const token = useCallback(async (): Promise<string | null> => {
    const t = await getToken();
    if (!t && requiresAuth) {
      throw new Error('useApi: no session token available');
    }
    return t;
  }, [getToken, requiresAuth]);

  return useMemo(
    () => ({
      // -------- /user/me ----------------------------------------------------
      async getMe(): Promise<Me> {
        const t = await token();
        const r = await fetch('/user/me', { headers: _headers(t) });
        return _handle<Me>(r);
      },

      // -------- /user/keys --------------------------------------------------
      async listKeys(): Promise<ApiKey[]> {
        const t = await token();
        const r = await fetch('/user/keys', { headers: _headers(t) });
        return _handle<ApiKey[]>(r);
      },

      async mintKey(label: string | null): Promise<MintedKey> {
        const t = await token();
        const r = await fetch('/user/keys', {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify({ label }),
        });
        return _handle<MintedKey>(r);
      },

      async revokeKey(fingerprint: string): Promise<{ ok: boolean }> {
        const t = await token();
        const r = await fetch('/user/keys/revoke', {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify({ fingerprint }),
        });
        return _handle<{ ok: boolean }>(r);
      },

      async getInstallHint(): Promise<InstallHint> {
        const t = await token();
        const r = await fetch('/user/install-hint', { headers: _headers(t) });
        return _handle<InstallHint>(r);
      },

      // -------- /user/account/* ---------------------------------------------
      async getProfile(): Promise<Profile> {
        const t = await token();
        const r = await fetch('/user/account/profile', { headers: _headers(t) });
        return _handle<Profile>(r);
      },

      async updateProfile(patch: ProfilePatch): Promise<Profile> {
        const t = await token();
        const r = await fetch('/user/account/profile', {
          method: 'PATCH',
          headers: _headers(t),
          body: JSON.stringify(patch),
        });
        return _handle<Profile>(r);
      },

      async getUsage(days: number): Promise<UsageReport> {
        const t = await token();
        const r = await fetch(`/user/account/usage?days=${days}`, { headers: _headers(t) });
        return _handle<UsageReport>(r);
      },

      async getSpending(months: number): Promise<SpendingReport> {
        const t = await token();
        const r = await fetch(`/user/account/spending?months=${months}`, { headers: _headers(t) });
        return _handle<SpendingReport>(r);
      },

      /** Every tenant and its users. Owner accounts only (403 otherwise). */
      async listAdminAccounts(): Promise<AdminAccount[]> {
        const t = await token();
        const r = await fetch('/user/admin/accounts', { headers: _headers(t) });
        return _handle<AdminAccount[]>(r);
      },

      async listPlans(): Promise<PlanInfo[]> {
        const t = await token();
        const r = await fetch('/user/billing/plans', { headers: _headers(t) });
        return _handle<PlanInfo[]>(r);
      },

      async listInvoices(): Promise<InvoiceList> {
        const t = await token();
        const r = await fetch('/user/billing/invoices', { headers: _headers(t) });
        return _handle<InvoiceList>(r);
      },

      // -------- /user/billing/* ---------------------------------------------
      async getBillingStatus(): Promise<BillingStatus> {
        const t = await token();
        const r = await fetch('/user/billing/status', {
          headers: _headers(t),
        });
        return _handle<BillingStatus>(r);
      },

      /** Models the server's Cursor key can run. Owner accounts only. */
      async listCursorModels(): Promise<CursorModel[]> {
        const t = await token();
        const r = await fetch('/user/billing/cursor-models', { headers: _headers(t) });
        return _handle<CursorModel[]>(r);
      },

      /** Models Évariste runs on its own key, with the price per million tokens. */
      async listHostedModels(): Promise<HostedModel[]> {
        const t = await token();
        const r = await fetch('/user/billing/hosted-models', { headers: _headers(t) });
        return _handle<HostedModel[]>(r);
      },

      /** Stripe Checkout for one pack of model credits (an amount from ``credit_packs``). */
      async buyCredits(amount_usd: number): Promise<{ checkout_url: string; mode?: string }> {
        const t = await token();
        const r = await fetch('/user/billing/credits', {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify({ amount_usd }),
        });
        return _handle<{ checkout_url: string; mode?: string }>(r);
      },

      /** Stripe Checkout for a plan; ``mode: 'portal'`` when the account already pays. */
      async createCheckout(
        plan: 'pro' | 'team',
        seats = 1,
      ): Promise<{ checkout_url: string; mode?: string }> {
        const t = await token();
        const r = await fetch('/user/billing/checkout', {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify({ plan, seats, price_lookup: `${plan}_monthly` }),
        });
        // ``mode`` is optional in the type because older responses
        // omitted it. The ``?`` means "might be missing"; the page
        // treats a missing mode the same as ``"dummy"``.
        return _handle<{ checkout_url: string; mode?: string }>(r);
      },

      async createPortal(): Promise<{ portal_url: string; mode?: string }> {
        const t = await token();
        const r = await fetch('/user/billing/portal', {
          method: 'POST',
          headers: _headers(t),
        });
        return _handle<{ portal_url: string; mode?: string }>(r);
      },

      // -------- /user/logs --------------------------------------------------
      async readLogs(
        before_id: number | null,
        limit = 50,
      ): Promise<AuditPage> {
        const t = await token();
        // The URL is a template literal passed DIRECTLY as the first
        // argument to fetch — do NOT hoist it into an intermediate
        // ``const url = …`` variable.  ``static_ts`` captures the
        // first literal arg of ``fetch(…)`` and does not follow
        // identifier assignments back to their definition, so an
        // intermediate variable makes this call site invisible to
        // ``link_frontend_to_backend``.
        //
        // We omit the ``&before_id=`` segment entirely on the first
        // page.  Earlier we sent an empty string; FastAPI's query
        // parser rejects that with a 422 because ``Optional[int]``
        // can't coerce ``""``.  Omitting the key is the correct way
        // to say "not provided" — the backend's default (``None``)
        // then applies.  The ternary stays inside the template so
        // ``fetch(…)``'s first arg remains a literal expression.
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

      // -------- /user/repos -------------------------------------------------
      async listRepos(): Promise<Repo[]> {
        const t = await token();
        const r = await fetch('/user/repos', { headers: _headers(t) });
        return _handle<Repo[]>(r);
      },

      // -------- /user/projects ----------------------------------------------
      async listProjects(): Promise<Project[]> {
        const t = await token();
        const r = await fetch('/user/projects', { headers: _headers(t) });
        return _handle<Project[]>(r);
      },

      async listDevelopments(limit = 8): Promise<Development[]> {
        const t = await token();
        const r = await fetch(`/user/developments?limit=${limit}`, { headers: _headers(t) });
        return _handle<Development[]>(r);
      },

      async createProject(
        name: string,
        description: string | null,
      ): Promise<Project> {
        const t = await token();
        const r = await fetch('/user/projects', {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify({ name, description }),
        });
        return _handle<Project>(r);
      },

      async getProject(project_id: string): Promise<ProjectDetail> {
        const t = await token();
        // Template literal interpolation is fine for the fetch URL
        // because Évariste's static_ts visitor rewrites every
        // ``${…}`` hole into ``{}`` before matching the backend
        // route — the shape `/user/projects/{}` matches
        // ``GET /user/projects/{project_id}`` cleanly.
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
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}`, {
          method: 'PATCH',
          headers: _headers(t),
          body: JSON.stringify(patch),
        });
        return _handle<Project>(r);
      },

      async deleteProject(project_id: string): Promise<{ ok: boolean }> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}`, {
          method: 'DELETE',
          headers: _headers(t),
        });
        return _handle<{ ok: boolean }>(r);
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
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/audit?template=orm_api_db_front`,
          { headers: _headers(t) },
        );
        return _handle<AuditReport>(r);
      },

      async getProjectArchitecture(project_id: string): Promise<ArchitectureView> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/architecture`,
          { headers: _headers(t) },
        );
        return _handle<ArchitectureView>(r);
      },

      async getProjectKnowledge(project_id: string): Promise<KnowledgeGraphView> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/knowledge`,
          { headers: _headers(t) },
        );
        return _handle<KnowledgeGraphView>(r);
      },

      async getTestDb(project_id: string): Promise<TestDbView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/test-db`, { headers: _headers(t) });
        return _handle<TestDbView>(r);
      },

      async generateTestDb(project_id: string): Promise<TestDbView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/test-db/generate`, {
          method: 'POST',
          headers: _headers(t),
        });
        return _handle<TestDbView>(r);
      },

      /** ``env`` replaces the saved variables; omit it to only switch mode. */
      async getDataEnvironment(project_id: string): Promise<DataEnvironmentView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/data-environment`, { headers: _headers(t) });
        return _handle<DataEnvironmentView>(r);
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
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/runtimes`, { headers: _headers(t) });
        return _handle<RuntimesView>(r);
      },

      async putRuntimes(project_id: string, versions: Record<string, string>): Promise<RuntimesView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/runtimes`, {
          method: 'PUT',
          headers: _headers(t),
          body: JSON.stringify({ versions }),
        });
        return _handle<RuntimesView>(r);
      },

      async listDatabases(project_id: string): Promise<DatabasesView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/databases`, { headers: _headers(t) });
        return _handle<DatabasesView>(r);
      },

      async discoverDatabases(project_id: string): Promise<DatabasesDiscoverView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/databases/discover`, { headers: _headers(t) });
        return _handle<DatabasesDiscoverView>(r);
      },

      async importDatabases(project_id: string, items: DatabaseImportItem[]): Promise<DatabasesView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/databases/import`, {
          method: 'POST', headers: _headers(t), body: JSON.stringify({ items }),
        });
        return _handle<DatabasesView>(r);
      },

      async listDatabaseCatalogs(project_id: string, database_id: string): Promise<DatabaseCatalogsView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/databases/${database_id}/catalogs`, {
          headers: _headers(t),
        });
        return _handle<DatabaseCatalogsView>(r);
      },

      async importDatabaseCatalog(
        project_id: string, database_id: string, body: DatabaseFromCatalog,
      ): Promise<DatabaseView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/databases/${database_id}/catalogs`, {
          method: 'POST', headers: _headers(t), body: JSON.stringify(body),
        });
        return _handle<DatabaseView>(r);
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
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/db-approvals`, { headers: _headers(t) });
        return _handle<DbApprovalView[]>(r);
      },

      async decideDbApproval(project_id: string, approval_id: string, approve: boolean): Promise<DbApprovalView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/db-approvals/${approval_id}`, {
          method: 'POST', headers: _headers(t), body: JSON.stringify({ approve }),
        });
        return _handle<DbApprovalView>(r);
      },

      async updateTestDb(
        project_id: string,
        body: { mode: TestDbMode; env?: Record<string, string> },
      ): Promise<TestDbView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/test-db`, {
          method: 'PUT',
          headers: _headers(t),
          body: JSON.stringify(body),
        });
        return _handle<TestDbView>(r);
      },

      async getEnvironment(project_id: string): Promise<EnvironmentView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/environment`, { headers: _headers(t) });
        return _handle<EnvironmentView>(r);
      },

      /** Seal a pasted ``.env`` or ``appsettings.json`` for Live previews. */
      async importEnvironment(
        project_id: string,
        body: { content: string; format?: 'auto' | 'env' | 'appsettings'; merge?: boolean },
      ): Promise<EnvironmentView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/environment/import`, {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify({ format: 'auto', merge: true, ...body }),
        });
        return _handle<EnvironmentView>(r);
      },

      /** Set or clear individual sealed Live parameters (DB / API URL overrides). */
      async putEnvironmentVars(
        project_id: string,
        body: { set?: Record<string, string>; unset?: string[] },
      ): Promise<EnvironmentView> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/environment/vars`, {
          method: 'PUT',
          headers: _headers(t),
          body: JSON.stringify({ set: body.set ?? {}, unset: body.unset ?? [] }),
        });
        return _handle<EnvironmentView>(r);
      },

      /** Unmasked project parameter values for the Eye / Copy buttons in Environment. */
      async revealEnvironmentVars(project_id: string): Promise<{ values: Record<string, string> }> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/environment/reveal`, { headers: _headers(t) });
        return _handle<{ values: Record<string, string> }>(r);
      },

      /** Scan repos + AI-infer runtime parameters and seal defaults. */
      /** Sync sealed Environment secrets and deploy ``fly.toml`` services to Fly.io. */
      async deployToFly(project_id: string, repo?: string): Promise<FlyDeployResult> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/environment/deploy-fly`, {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify(repo ? { repo } : {}),
        });
        return _handle<FlyDeployResult>(r);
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
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/savings/log`,
          { headers: _headers(t) },
        );
        return _handle<SavingsLogRow[]>(r);
      },

      async getSavingsHistory(days: number, project_id?: string): Promise<SavingsHistory> {
        const t = await token();
        const q = new URLSearchParams({ days: String(days) });
        if (project_id) q.set('project_id', project_id);
        const r = await fetch(`/user/savings/history?${q}`, { headers: _headers(t) });
        return _handle<SavingsHistory>(r);
      },

      async getProjectGraph(project_id: string): Promise<ProjectGraph> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/graph`,
          { headers: _headers(t) },
        );
        return _handle<ProjectGraph>(r);
      },

      async askProject(
        project_id: string,
        body: AskRequest,
      ): Promise<AskResponse> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/ask`, {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify(body),
        });
        return _handle<AskResponse>(r);
      },

      /** A turn sent with ``turn_id``, as saved so far: its trace while it
       *  runs, its answer or error once it ends. */
      async getChatTurn(project_id: string, turn_id: string): Promise<ChatTurnState> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/chat/turns/${encodeURIComponent(turn_id)}`,
          { headers: _headers(t) },
        );
        return _handle<ChatTurnState>(r);
      },

      async listChatTurns(project_id: string, limit = 100): Promise<ChatTurnState[]> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/chat/turns?limit=${limit}`,
          { headers: _headers(t) },
        );
        return _handle<ChatTurnState[]>(r);
      },

      async cancelChatTurn(project_id: string, turn_id: string): Promise<ChatTurnState> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/chat/turns/${encodeURIComponent(turn_id)}/cancel`,
          { method: 'POST', headers: _headers(t) },
        );
        return _handle<ChatTurnState>(r);
      },

      /** ``POST /user/projects/{id}/rescan`` — server-side clone +
       *  scan of every attached repo. Blocks until the scan
       *  completes (currently 2–5s per small repo); the UI should
       *  show a spinner until the promise settles. */
      async rescanProject(project_id: string): Promise<RescanResponse> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/rescan`, {
          method: 'POST',
          headers: _headers(t),
        });
        return _handle<RescanResponse>(r);
      },

      async getWorkspace(project_id: string): Promise<WorkspaceState> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/workspace`,
          { headers: _headers(t) },
        );
        return _handle<WorkspaceState>(r);
      },

      /** Every repo's branches, the remote's as last fetched; ``refresh`` fetches again. */
      async getWorkspaceBranches(project_id: string, refresh = false): Promise<BranchList> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/workspace/branches?refresh=${refresh}`,
          { headers: _headers(t) },
        );
        return _handle<BranchList>(r);
      },

      /** Checkout files whose path contains ``q``, to join to a turn. */
      /** ``POST /user/projects/{id}/files``: the raw bytes as the body.
       *  The server reads the type from the bytes and keeps the file for
       *  the next ask, whose ``attachments`` name it by ``file_id``. */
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
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/workspace/revert`,
          {
            method: 'POST',
            headers: _headers(t),
            body: JSON.stringify({ repo, sha }),
          },
        );
        return _handle<WorkspaceState>(r);
      },

      /** ``onto_default``: fast-forward the repo's default branch to the
       *  work branch (needs push-to-main on the project). */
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

      // -------- /user/people, /user/projects/{id}/access and /members ---------
      async getProjectAccess(project_id: string): Promise<ProjectAccess> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/access`, { headers: _headers(t) });
        return _handle<ProjectAccess>(r);
      },

      /** Invite ``body.email`` to this project; emails them when they have no sign-in. */
      async inviteToProject(project_id: string, body: ProjectInvite): Promise<ProjectMemberAdded> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/members`, {
          method: 'POST', headers: _headers(t), body: JSON.stringify(body),
        });
        return _handle<ProjectMemberAdded>(r);
      },

      async changeProjectMember(project_id: string, member_id: string, body: MemberRights): Promise<ProjectAccess> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/members/${member_id}`, {
          method: 'PATCH', headers: _headers(t), body: JSON.stringify(body),
        });
        return _handle<ProjectAccess>(r);
      },

      async removeProjectMember(project_id: string, member_id: string): Promise<ProjectAccess> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/members/${member_id}`, {
          method: 'DELETE', headers: _headers(t),
        });
        return _handle<ProjectAccess>(r);
      },

      async listPeople(): Promise<PeopleView> {
        const t = await token();
        const r = await fetch('/user/people', { headers: _headers(t) });
        return _handle<PeopleView>(r);
      },

      async invitePerson(body: AccountInvite): Promise<InviteSent> {
        const t = await token();
        const r = await fetch('/user/people', {
          method: 'POST', headers: _headers(t), body: JSON.stringify(body),
        });
        return _handle<InviteSent>(r);
      },

      async resendInvite(email: string): Promise<InviteSent> {
        const t = await token();
        const r = await fetch('/user/people/resend', {
          method: 'POST', headers: _headers(t), body: JSON.stringify({ email }),
        });
        return _handle<InviteSent>(r);
      },

      /** Take ``email`` off every project of the account. */
      async removePerson(email: string): Promise<PeopleView> {
        const t = await token();
        const r = await fetch(`/user/people/${encodeURIComponent(email)}`, {
          method: 'DELETE', headers: _headers(t),
        });
        return _handle<PeopleView>(r);
      },

      /** Branches per repo as last fetched, and the branch the chat, the graph
       *  and Live are on. ``refresh`` fetches every remote first. */
      async getGit(project_id: string, refresh = false): Promise<GitState> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/git?refresh=${refresh}`,
          { headers: _headers(t) },
        );
        return _handle<GitState>(r);
      },

      /** Put ``views`` (default: the chat, the graph and Live) of one repo or
       *  all on ``branch``; Évariste then rebuilds what changed and checks
       *  the frontends' calls. */
      async gitSwitch(
        project_id: string,
        branch: string,
        repo?: string | null,
        { create = false, views }: { create?: boolean; views?: GitView[] } = {},
      ): Promise<GitMoveResult> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/git/switch`,
          {
            method: 'POST',
            headers: _headers(t),
            body: JSON.stringify({ branch, repo: repo ?? null, create, ...(views ? { views } : {}) }),
          },
        );
        return _handle<GitMoveResult>(r);
      },

      /** Show ``branch`` in the graph or in Live, or follow the chat with ``null``. */
      async gitView(
        project_id: string,
        view: 'graph' | 'live',
        branch: string | null,
        repo?: string | null,
      ): Promise<GitMoveResult> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/git/view`,
          {
            method: 'POST',
            headers: _headers(t),
            body: JSON.stringify({ view, branch, repo: repo ?? null }),
          },
        );
        return _handle<GitMoveResult>(r);
      },

      /** Bring one repo or all to their remote branch's latest (fast-forward). */
      async gitPull(project_id: string, repo?: string | null): Promise<GitMoveResult> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/git/pull`,
          {
            method: 'POST',
            headers: _headers(t),
            body: JSON.stringify({ repo: repo ?? null }),
          },
        );
        return _handle<GitMoveResult>(r);
      },

      /** Commit uncommitted edits in one repo, or every repo when ``repo`` is omitted. */
      async gitCommit(project_id: string, message: string, repo?: string | null): Promise<GitMoveResult> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/git/commit`, {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify({ message, repo: repo ?? null }),
        });
        return _handle<GitMoveResult>(r);
      },

      /** Push the current branch of one repo, or every repo, to origin. */
      async gitPush(project_id: string, repo?: string | null): Promise<GitMoveResult> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/git/push`, {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify({ repo: repo ?? null }),
        });
        return _handle<GitMoveResult>(r);
      },

      /** Throw away uncommitted edits. Tracked files return to HEAD; new files are removed. */
      async gitDiscard(project_id: string, repo?: string | null): Promise<GitMoveResult> {
        const t = await token();
        const r = await fetch(`/user/projects/${project_id}/git/discard`, {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify({ repo: repo ?? null }),
        });
        return _handle<GitMoveResult>(r);
      },

      async startPreview(project_id: string): Promise<WorkspaceState> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/preview/start`,
          { method: 'POST', headers: _headers(t) },
        );
        return _handle<WorkspaceState>(r);
      },

      /** Start these repos' apps in Live, or restart them; the others keep running. */
      async runPreviewApps(project_id: string, repos: string[]): Promise<WorkspaceState> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/preview/run`,
          {
            method: 'POST',
            headers: _headers(t),
            body: JSON.stringify({ repos }),
          },
        );
        return _handle<WorkspaceState>(r);
      },

      /** Stop the preview, or with ``repos`` only those apps. */
      async stopPreview(project_id: string, repos?: string[]): Promise<WorkspaceState> {
        const t = await token();
        const r = await fetch(
          `/user/projects/${project_id}/preview/stop`,
          { method: 'POST', headers: _headers(t), body: repos ? JSON.stringify({ repos }) : undefined },
        );
        return _handle<WorkspaceState>(r);
      },

      // -------- /user/integrations ------------------------------------------
      async listIntegrations(): Promise<Integration[]> {
        const t = await token();
        const r = await fetch('/user/integrations', { headers: _headers(t) });
        return _handle<Integration[]>(r);
      },

      /** The provider's authorize URL. Fetched with the session token
       *  (a top-level navigation can't carry it); the caller then
       *  ``window.location.assign``s the result.
       */
      async connectUrl(provider: IntegrationProvider): Promise<string> {
        const t = await token();
        const r = await fetch(
          `/user/integrations/${provider}/connect`,
          { headers: _headers(t) },
        );
        return (await _handle<OAuthStart>(r)).url;
      },

      async listProviderRepos(
        provider: IntegrationProvider,
      ): Promise<ProviderReposResponse> {
        const t = await token();
        const r = await fetch(
          `/user/integrations/${provider}/repos`,
          { headers: _headers(t) },
        );
        return _handle<ProviderReposResponse>(r);
      },

      async importProviderRepo(
        provider: IntegrationProvider,
        full_name: string,
        project_id: string | null,
      ): Promise<{
        repo_id: string;
        name: string;
        provider: string;
        attached_to_project_id?: string | null;
        rescan?: { nodes?: number; error?: string } | null;
        already_attached?: boolean;
      }> {
        const t = await token();
        const r = await fetch(
          `/user/integrations/${provider}/import`,
          {
            method: 'POST',
            headers: _headers(t),
            body: JSON.stringify({ full_name, project_id }),
          },
        );
        return _handle(r);
      },

      async disconnectIntegration(
        provider: IntegrationProvider,
      ): Promise<{ ok: boolean }> {
        const t = await token();
        const r = await fetch(`/user/integrations/${provider}`, {
          method: 'DELETE',
          headers: _headers(t),
        });
        return _handle<{ ok: boolean }>(r);
      },

      async connectSentryToken(
        sentryToken: string,
      ): Promise<SentryConnectResponse> {
        const t = await token();
        const r = await fetch('/user/integrations/sentry/token', {
          method: 'POST',
          headers: _headers(t),
          body: JSON.stringify({ token: sentryToken }),
        });
        return _handle<SentryConnectResponse>(r);
      },

      async listSentryFeedback(opts?: {
        org?: string;
        status?: 'unresolved' | 'resolved' | 'ignored' | 'all';
        period?: string;
        limit?: number;
      }): Promise<SentryFeedbackResponse> {
        const t = await token();
        const qs = new URLSearchParams();
        if (opts?.org) qs.set('org', opts.org);
        if (opts?.status) qs.set('status', opts.status);
        if (opts?.period) qs.set('period', opts.period);
        if (opts?.limit) qs.set('limit', String(opts.limit));
        const r = await fetch(`/user/integrations/sentry/feedback?${qs.toString()}`, {
          headers: _headers(t),
        });
        return _handle<SentryFeedbackResponse>(r);
      },
    }),
    [token],
  );
}
