/**
 * Response shapes for every backend endpoint consumed by the SPA.
 *
 * These are hand-typed against the Pydantic models in
 * ``evariste.server.routers._schemas`` (backend repo).
 * ``@hey-api/openapi-ts`` can regenerate the file from the
 * backend's ``openapi.json`` via ``npm run generate:api`` — the
 * hand-written shapes stay authoritative until we flip over to
 * the generated client.
 *
 * Keeping types separate from the fetch call sites in
 * ``./client.ts`` matters for Évariste's static TypeScript visitor:
 * the HTTP linker only cares about call-site literals, so pulling
 * the type declarations out of ``client.ts`` makes that file's
 * graph node a tight set of ``fetch("/user/...", …)`` sites
 * instead of a mixed types-and-calls grab-bag.
 */

/** Return of ``GET /user/me``. */
export type Me = {
  tenant_id: string;
  plan: string;
  sub_status: string;
  email: string | null;
  display_name: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  created_at: number;
};

/** One row of ``GET /user/keys``. */
export type ApiKey = {
  fingerprint: string;
  label: string | null;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
};

/** Return of ``POST /user/keys``. */
export type MintedKey = { api_key: string };

/** ``GET /user/install-hint`` (``InstallHintResponse``). */
export type InstallHint = {
  curl_install: string;
  websocket_url: string;
  mcp_url: string;
  cursor_config: Record<string, unknown>;
  note: string;
};

/** ``GET /user/account/profile`` (``ProfileRead``). */
export type Profile = {
  email: string;
  first_name: string | null;
  last_name: string | null;
  handle: string | null;
  member_since: number;
  plan: string;
  sub_status: string;
};

/** ``PATCH /user/account/profile`` (``ProfilePatch``): a blank string clears a field. */
export type ProfilePatch = Partial<Pick<Profile, 'first_name' | 'last_name' | 'handle'>>;

/** Who paid the model vendor for a turn. */
export type UsageSource = 'hosted' | 'byok' | 'cursor';

/** One model under one payer (``ModelUsage``). ``cost_usd`` is the vendor's
 *  list price; ``billed_usd`` is what Évariste charged. */
export type ModelUsage = {
  model: string;
  provider: string;
  source: UsageSource;
  turns: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  billed_usd: number;
};

export type UsageDay = {
  day: number;
  input_tokens: number;
  output_tokens: number;
  turns: number;
  files_changed: number;
};

export type EditRow = {
  at: number;
  project_id: string;
  project_name: string | null;
  question: string | null;
  model: string | null;
  files_changed: number;
  tool_calls: number;
  tokens_saved: number;
};

export type CommitRow = {
  at: number;
  project_id: string;
  project_name: string | null;
  repo: string;
  sha: string;
  message: string;
};

/** ``GET /user/account/usage`` (``UsageReport``). */
export type UsageReport = {
  since: number;
  until: number;
  turns: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  billed_usd: number;
  files_changed: number;
  commit_count: number;
  models: ModelUsage[];
  days: UsageDay[];
  edits: EditRow[];
  commits: CommitRow[];
};

export type SpendMonth = {
  month: number;
  billed_usd: number;
  cost_usd: number;
  hosted_turns: number;
  turns: number;
};

/** ``GET /user/account/spending`` (``SpendingReport``). */
export type SpendingReport = {
  owner: boolean;
  markup: number;
  months: SpendMonth[];
  this_month: ModelUsage[];
};

/** One entry of ``GET /user/billing/plans``; ``price_usd`` is null while in beta. */
export type PlanInfo = {
  id: string;
  name: string;
  price_usd: number | null;
  interval: string;
  blurb: string;
  features: string[];
  current: boolean;
  /** Team: ``price_usd`` is per seat, from ``min_seats`` up. */
  per_seat: boolean;
  min_seats: number;
  /** Hosted-model usage included each month (per seat on Team), USD. */
  included_usd: number;
  previews: number;
  people: number;
  /** Projects the plan allows, and repos in each (10000 = no limit). */
  projects: number;
  repos: number;
};

export type InvoiceRow = {
  id: string;
  number: string | null;
  created: number;
  amount_usd: number;
  currency: string;
  status: string;
  hosted_url: string | null;
  pdf_url: string | null;
};

/** ``GET /user/billing/invoices`` (``InvoiceList``). */
export type InvoiceList = { stripe: boolean; invoices: InvoiceRow[] };

/** Return of ``GET /user/billing/status``. */
export type BillingStatus = {
  plan: string;
  sub_status: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  next_action: string;
  hosted_models: boolean;
  /** Owner account: every feature on, hosted tokens not billed. */
  owner: boolean;
  /** The chat may offer Cursor models (owner, server has ``CURSOR_API_KEY``). */
  cursor_models: boolean;
  token_markup: number;
  /** What the plan allows now. */
  seats: number;
  included_usd: number;
  previews: number;
  people: number;
  /** Projects the plan allows, and repos in each (10000 = no limit). */
  projects: number;
  repos: number;
  /** What is left of ``included_usd`` this month, USD. */
  included_left_usd: number;
  /** Bought credits left, USD. They do not expire. */
  credit_usd: number;
  /** The amounts ``POST /user/billing/credits`` accepts, USD. */
  credit_packs: number[];
  /** Credits can be bought on this server (it has a Stripe key). */
  credits_live: boolean;
  /** Checkout charges for real on this server. */
  stripe_live: boolean;
  usage_month: {
    turns?: number;
    input_tokens?: number;
    output_tokens?: number;
    billed_usd?: number;
  };
};

/** One row of ``GET /user/billing/cursor-models`` (``CursorModel``). */
export type CursorModel = { id: string; label: string };

/** One row of ``GET /user/billing/hosted-models`` (``HostedModel``): a model
 *  Évariste runs on its key, with what the customer pays per million tokens. */
export type HostedModel = {
  id: string;
  label: string;
  input_usd: number;
  output_usd: number;
  reasoning: boolean;
};

/** One row of ``GET /user/admin/accounts`` (``AdminAccount``): a tenant and its people. */
export type AdminAccount = {
  id: string;
  sub_status: string;
  plan: string;
  email: string | null;
  display_name: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  created_at: number;
  users: {
    id: string;
    tenant_id: string;
    email: string;
    display_name: string | null;
    role: string;
    created_at: number;
    last_login_at: number | null;
  }[];
  projects: number;
  repos: number;
  turns_month: number;
  billed_month_usd: number;
};

/** One row of ``GET /user/developments``: what a scan changed. */
export type Development = {
  project_id: string;
  project_name: string;
  version: string;
  at: number;
  repos_added: string[];
  repos_removed: string[];
  routes_added: string[];
  routes_removed: string[];
  routes_changed: string[];
  symbols_added: string[];
  symbols_removed: string[];
  symbols_changed: string[];
  files: string[];
};

/** One row inside an :type:`AuditPage`. */
export type AuditEntry = {
  id: number;
  event: string;
  user_id: string | null;
  ip_hash: string | null;
  metadata: Record<string, unknown> | null;
  created_at: number;
};

/** Return of ``GET /user/logs``. */
export type AuditPage = {
  entries: AuditEntry[];
  next_cursor: number | null;
};

// ---------------------------------------------------------------------------
// Projects — user-visible grouping of repos.
// ---------------------------------------------------------------------------
// Mirrors ``ProjectRead`` / ``ProjectDetail`` / ``RepoRead`` from
// ``evariste.server.routers.projects`` + ``..models``.

/** One row of ``GET /user/projects`` (``ProjectListItem``). ``savings``
 *  is absent on create / patch replies, hence optional. */
export type Project = {
  id: string;
  name: string;
  description: string | null;
  /** ``'example'`` for the built-in self-scan, whatever it was renamed to. */
  kind?: 'example' | null;
  created_at: number;
  updated_at: number | null;
  repo_count: number;
  savings?: ProjectSavings;
};

/** One row of ``GET /user/projects/{id}/flags`` (``FlagRead``). */
export type AgentFlag = {
  id: string;
  kind: string;
  subject: string;
  detail: string | null;
  tool: string | null;
  stream: string | null;
  created_at: number;
};

/** ``GET /user/projects/{id}/audit`` (``AuditReport``). */
export type AuditChain = {
  route: string | null;
  handler: string;
  db_path: string[];
  models: Record<string, 'read' | 'write'>;
  fetchers: string[];
  ui: string[];
  breaks: string[];
};

export type AuditBreak = {
  kind: string;
  where: string | null;
  node: string;
  line: number | null;
};

export type AuditReport = {
  template: string;
  version: string | null;
  scope: string | null;
  summary: {
    routes: number;
    models: number;
    routes_with_front: number;
    routes_with_db: number;
    breaks: Record<string, number>;
  };
  chains: AuditChain[];
  truncated: number;
  breaks: AuditBreak[];
  next: string[];
};

export type ArchLayer = 'ui' | 'client' | 'api' | 'schema' | 'service' | 'integration' | 'data';

/** A table column or a schema field. ``fk`` names the referenced table. */
export type ArchField = {
  name: string;
  type: string;
  pk: boolean;
  fk: string | null;
};

export type ArchMember = {
  id: string;
  label: string;
  kind: string;
  route: string | null;
  file: string | null;
  line: number | null;
  labels: string[];
  fields: ArchField[];
};

export type ArchCluster = {
  id: string;
  layer: ArchLayer;
  label: string;
  module: string;
  repo: string | null;
  count: number;
  members: ArchMember[];
  labels: Record<string, number>;
  /** Data boxes only: the table, its columns, and its database id. */
  table: string | null;
  fields: ArchField[];
  db: string | null;
};

/** A database the backend uses; ``also`` = engines seen in dev/tests. */
export type ArchDatabase = {
  id: string;
  engine: string;
  repo: string | null;
  also: string[];
  tables: number;
};

export type ArchEdge = {
  source: string;
  target: string;
  kind: 'call' | 'http' | 'read' | 'write' | 'uses' | 'fk';
  weight: number;
};

/** ``GET /user/projects/{id}/architecture``. ``index`` maps a symbol id
 *  to the cluster that holds it, so live activity can light boxes. */
export type ArchitectureView = {
  version: string | null;
  layers: ArchLayer[];
  nodes: ArchCluster[];
  edges: ArchEdge[];
  symbols: Partial<Record<ArchLayer, number>>;
  index: Record<string, string>;
  databases: ArchDatabase[];
};

export type KnowledgeConceptKind = 'domain' | 'feature' | 'invariant' | 'intent' | 'doc';

export type KnowledgeConcept = {
  id: string;
  name: string;
  kind: KnowledgeConceptKind | string;
  summary: string;
  keywords: string[];
  source: string;
  weight: number;
  node_count: number;
  repo: string | null;
  metadata: Record<string, unknown>;
};

export type KnowledgeFactEdge = {
  source: string;
  target: string;
  relation: 'implements' | 'touches' | 'constrained_by' | 'verified_by' | 'learned_from' | 'documents' | 'relates_to' | string;
  weight: number;
  evidence: string;
};

export type KnowledgeCodeNode = {
  id: string;
  label: string;
  kind: string;
  repo: string | null;
  route: string | null;
  file: string | null;
  line: number | null;
  end_line: number | null;
  signature: string | null;
  ast_kind: string | null;
  ast_path: string | null;
  start_byte: number | null;
  end_byte: number | null;
};

export type KnowledgeGraphStats = {
  concept_count: number;
  edge_count: number;
  code_node_count: number;
  ast_addressed_count: number;
  by_kind: Record<string, number>;
};

/** ``GET /user/projects/{id}/knowledge`` — Conceptual Knowledge Graph -> AST-addressed Code Nodes. */
export type KnowledgeGraphView = {
  version: string | null;
  concepts: KnowledgeConcept[];
  edges: KnowledgeFactEdge[];
  code_nodes: KnowledgeCodeNode[];
  stats: KnowledgeGraphStats;
};

export type NodeLink = {
  id: string;
  label: string;
  kind: string;
  route: string | null;
  edge: string;
};

/** ``GET /user/projects/{id}/node?id=`` — the click panel. */
export type NodeDetail = {
  id: string;
  label: string;
  kind: string;
  repo: string | null;
  route: string | null;
  file: string | null;
  line: number | null;
  signature: string | null;
  docstring: string | null;
  layer: ArchLayer | null;
  annotations: { label: string; notes: string | null; source: string | null; confidence: number | null }[];
  callers: NodeLink[];
  callees: NodeLink[];
  http_in: NodeLink[];
  http_out: NodeLink[];
  models: Record<string, string>;
  impact: { symbols: number; routes: string[] };
  tests: string[] | null;
  contract: NodeContract | null;
};

/** An endpoint's request story (``NodeContract``); null for other symbols. */
export type NodeContract = {
  injected: { name: string | null; provider: string | null }[];
  body: { model: string; fields: string[] } | null;
  returns: { model: string; fields: string[] } | null;
  db_path: string[];
  /** ORM model name → ``read`` or ``write``. */
  models: Record<string, 'read' | 'write'>;
  breaks: string[];
};

/** ``GET /user/projects/{id}/savings/log`` — one row per agent turn. */
export type SavingsLogRow = {
  id: string;
  question: string | null;
  model: string | null;
  tokens_saved: number;
  seconds_saved: number;
  tool_calls: number;
  tools: Record<string, number>;
  files_changed: number;
  nodes_touched: number;
  snapshot_version: string | null;
  created_at: number;
  /** How the numbers were reached; empty on turns logged before it existed. */
  detail: SavingsDetail | Record<string, never>;
};

/** One graph read and the files it stood in for. */
export type SavingsStep = {
  tool: string;
  target: string;
  result_chars: number;
  /** ``read_anyway``: the agent also read this file whole, so it earns nothing. */
  files: { path: string; chars: number; read_anyway?: boolean }[];
  /** False when the provider sent no token count for that round. */
  measured: boolean;
};

export type SavingsDetail = {
  /** Tokens the graph answers cost, as counted by the model provider. */
  graph_tokens: number;
  graph_chars: number;
  /** Characters of the whole files those answers replaced. */
  file_chars: number;
  /** Those files at the same tokens-per-character rate. */
  file_tokens: number;
  /** ``file_tokens - graph_tokens``: the files kept out of one request. */
  once_tokens?: number;
  /** The same files kept out of each later request, up to ``resend_cap``. */
  resent_tokens?: number;
  resend_cap?: number;
  /** Spared tokens at the model's input price, re-sends at the cached rate. */
  usd_saved?: number;
  seconds_per_1k_tokens: number;
  /** The provider sent one token total for the run (Cursor): the graph's
   *  share is taken at 4 characters per token instead of counted. */
  estimated?: boolean;
  steps: SavingsStep[];
};

export type ProjectSavings = {
  tokens_saved: number;
  seconds_saved: number;
  turns: number;
  tool_calls: number;
};

/** One UTC day of ``SavingsHistory``. ``day`` is epoch seconds at 00:00 UTC.
 *  Without the graph the same turns cost ``tokens_spent + tokens_saved``. */
export type SavingsDay = {
  day: number;
  tokens_saved: number;
  tokens_spent: number;
  seconds_saved: number;
  seconds_spent: number;
  turns: number;
};

/** What the graph store keeps (``KnowledgeStats``). */
export type KnowledgeStats = {
  memories: number;
  flags: number;
  snapshots: number;
  nodes: number;
  edges: number;
};

/** ``GET /user/savings/history`` (``SavingsHistory``). */
export type SavingsHistory = {
  days: SavingsDay[];
  tokens_saved: number;
  tokens_spent: number;
  seconds_saved: number;
  seconds_spent: number;
  turns: number;
  knowledge: KnowledgeStats;
};

/** One row of ``GET /user/repos`` (and the ``repos`` array on
 *  ``GET /user/projects/{id}``). */
export type Repo = {
  id: string;
  name: string;
  project_id: string | null;
  provider: string | null;
  provider_repo_id: string | null;
  default_branch: string;
  created_at: number;
  last_scanned_at: number | null;
  last_scan_version: string | null;
};

/** Return of ``GET /user/projects/{id}``. */
export type ProjectDetail = Project & {
  repos: Repo[];
  savings?: ProjectSavings;
};

// ---------------------------------------------------------------------------
// Graph — the slim payload for the react-flow viz.
// ---------------------------------------------------------------------------
// Trimmed from the full ``evariste.graph.Node`` on the server so
// the wire payload stays small (an unfiltered scan can top 10 MB;
// our ``/projects/{id}/graph`` endpoint caps nodes + edges).

export type GraphNode = {
  id: string;
  label: string;
  kind: 'module' | 'class' | 'function' | 'endpoint' | 'global';
  repo: string | null;
  file: string | null;
  line: number | null;
  route: string | null;
  parent: string | null;
  /** Detector + agent stamps from the loaded memory graph. */
  labels?: string[];
};

export type GraphEdge = {
  source: string;
  target: string;
  kind: 'contains' | 'call' | 'calls_http' | 'reads' | 'writes';
  cross_repo: boolean;
};

export type ProjectGraph = {
  version: string | null;
  repos: string[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  endpoint_count: number;
  cross_repo_edge_count: number;
  bookmark_counts?: Record<string, number>;
  verified_count?: number;
};

// ---------------------------------------------------------------------------
// LLM Q&A — BYOK; the key is never stored server-side.
// ---------------------------------------------------------------------------

/** ``openrouter`` runs on the user's own OpenRouter key, or with no key on
 *  Évariste's, paid from the account's credits. */
export type LLMProvider = 'openai' | 'anthropic' | 'gemini' | 'openrouter';
/** Chat providers: the BYOK ones, plus Cursor for owner accounts on a
 *  server with ``CURSOR_API_KEY`` (no key in the browser). */
export type ChatProvider = LLMProvider | 'cursor';

export type AskMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type AskRequest = {
  provider: ChatProvider;
  model: string;
  /** Omit to run on Évariste's hosted key (paid plans). */
  llm_api_key?: string;
  messages: AskMessage[];
  reasoning?: ReasoningLevel;
  temperature?: number;
  /** The conversation's ``evariste/…`` branch from the first reply. */
  branch?: string;
  /** An existing branch per repo, by repo name; wins over ``branch``.
   *  Omit both for a new branch in every repo (agent, debug) or the
   *  current branches (ask, plan). */
  repo_branches?: Record<string, string>;
  mode?: ChatMode;
  attachments?: Attachment[];
  /** Let the change map's local cost score pick the model: small and
   *  medium turns run on the provider's cheap model, hard ones on ``model``. */
  auto_model?: boolean;
  /** This browser's id for the turn: the server saves the turn under it as
   *  it runs and finishes it even if the request drops. */
  turn_id?: string;
  chat_id?: string;
};

/** ``GET /user/projects/{id}/chat/turns/{turn_id}``: a turn as saved so far. */
export type ChatTurnState = {
  id: string;
  status: 'running' | 'done' | 'error' | 'interrupted' | 'cancelled';
  question: string;
  chat_id?: string | null;
  /** The chat's trace items (thinking, text, step, status). */
  trace: { kind: 'thinking' | 'text' | 'step' | 'status'; text?: string; tool?: string;
           target?: string | null; evariste?: boolean }[];
  response: AskResponse | null;
  error: string | null;
  created_at?: number;
  updated_at: number;
};

/** agent edits; ask and plan only read; debug finds the cause, then fixes. */
export type ChatMode = 'agent' | 'ask' | 'plan' | 'debug';

/** A file joined to a turn, from exactly one source: the checkout
 *  (``path``, read on the server), an upload (``file_id``), or inline
 *  text (``content``). */
export type Attachment =
  | { name: string; path: string; file_id?: never; content?: never }
  | { name: string; file_id: string; path?: never; content?: never }
  | { name: string; content: string; path?: never; file_id?: never };

/** ``POST /user/projects/{id}/files`` (``ChatFileRead``): a stored upload. */
export type ChatFile = {
  id: string;
  name: string;
  kind: 'text' | 'image' | 'pdf';
  mime: string;
  size: number;
};

/** ``GET /user/projects/{id}/workspace/branches``, one row per repo. */
export type RepoBranchList = {
  repo: string;
  current: string;
  default: string;
  local: string[];
  /** Heads on the remote, asked live. */
  remote: string[];
};

export type BranchList = { repos: RepoBranchList[] };

/** ``GET /user/projects/{id}/workspace/files``: paths from the checkout root. */
export type FileList = { files: string[] };

export type ReasoningLevel = 'off' | 'low' | 'medium' | 'high';

export type RepoRevision = {
  repo: string;
  sha: string;
  message: string;
};

export type AskResponse = {
  reply: string;
  mode?: ChatMode;
  /** Repos whose edits a read-only turn set aside with ``git stash``. */
  stashed?: string[];
  tool_rounds_used: number;
  finish_reason: string;
  branch?: string | null;
  changes?: {
    path: string;
    additions: number;
    deletions: number;
    status: 'added' | 'modified' | 'deleted' | 'renamed';
    patch?: string;
  }[];
  tokens_saved?: number;
  seconds_saved?: number;
  revisions?: RepoRevision[];
  snapshot_version?: string | null;
  preview_url?: string | null;
  /** Which model ran the turn and the local score that chose it. */
  routing?: TurnRouting | null;
  /** Front-to-back findings on what the turn touched (a route nothing fetches, …). */
  checks?: string[];
};

// ---------------------------------------------------------------------------
// People — ``/user/people``, ``/user/projects/{id}/access`` and ``/members``
// ---------------------------------------------------------------------------

export type AccessLevel = 'none' | 'read' | 'write' | 'owner';
export type GrantRole = 'read' | 'write';

/** ``MemberRights``: what someone may do on a project. ``branches`` are globs. */
export type MemberRights = {
  role: GrantRole;
  can_push_main: boolean;
  branches: string[];
};

/** ``ProjectInvite``: ``POST /user/projects/{id}/members``. */
export type ProjectInvite = MemberRights & { email: string };

/** ``AccountInvite``: ``POST /user/people``, one invite reaching several projects. */
export type AccountInvite = ProjectInvite & { project_ids: string[] };

/** ``InviteSent``. ``emailed`` false comes with ``note`` saying why. */
export type InviteSent = {
  email: string;
  projects: string[];
  emailed: boolean;
  note: string;
};

/** ``ProjectPerson``: someone who reaches the project, and whether they work
 *  on it now. ``member_id`` is null for account admins. */
export type ProjectPerson = {
  email: string;
  user_id?: string | null;
  member_id?: string | null;
  name?: string | null;
  joined: boolean;
  level: AccessLevel;
  can_push_main: boolean;
  branches: string[];
  working: boolean;
  last_turn_at?: number | null;
  linked: { repo?: string | null; branch?: string | null; since?: number | null }[];
};

/** ``MyAccess``: the caller's rights; ``manage`` = account admin. */
export type MyAccess = {
  level: AccessLevel;
  can_push_main: boolean;
  branches: string[];
  manage: boolean;
};

/** ``ProjectAccessView``. */
export type ProjectAccess = {
  me: MyAccess;
  people: ProjectPerson[];
};

/** ``ProjectMemberAdded``: the invite result and the project's people after it. */
export type ProjectMemberAdded = {
  invite: InviteSent;
  access: ProjectAccess;
};

/** ``PersonGrant``: one project a person reaches. */
export type PersonGrant = MemberRights & {
  member_id: string;
  project_id: string;
  project_name: string;
};

/** ``AccountPerson``. */
export type AccountPerson = {
  email: string;
  user_id?: string | null;
  name?: string | null;
  joined: boolean;
  admin: boolean;
  projects: PersonGrant[];
};

/** ``GET /user/people`` (``PeopleView``). ``manage``: the caller is an admin. */
export type PeopleView = {
  manage: boolean;
  people: AccountPerson[];
  projects: { id: string; name: string }[];
};

/** ``AskResponse.routing`` (``TurnRouting``). */
export type TurnRouting = {
  model: string;
  tier: string;
  score: number;
  routed: boolean;
};

export type WorkspaceRepoState = {
  name: string;
  sha: string;
  branch: string;
  dirty: boolean;
  history: RepoRevision[];
};

/** One app of a running preview. Frontends have a ``url``; backends
 *  are reached through the frontends, by the ``routes`` found in them.
 *  ``branch``/``sha``: the version it was started from. */
export type PreviewApp = {
  repo: string;
  kind: string;
  url?: string | null;
  running: boolean;
  /** Its port answers. Running but not ready: still installing or compiling. */
  ready?: boolean;
  /** Compile/start failed while the process is still up — not "starting". */
  failed?: boolean;
  /** The newest log line while it is not ready; error summary when ``failed``. */
  log?: string;
  routes: number;
  branch?: string;
  sha?: string;
  /** 'phone': a mobile app. Flutter shows in a phone frame; Expo runs natively. */
  device?: 'phone' | null;
  /** `exp://…` for Expo Go (QR code) and `evariste sim`, once the tunnel is up. */
  native_url?: string | null;
  /** The app's Expo SDK, e.g. `58.0.0`. */
  sdk?: string | null;
};

export type GitCommit = { sha: string; subject: string; author: string; at: number; evariste: boolean };

/** A branch here (``local``), on the remote, or both. ``ahead``: commits
 *  only here; ``behind``: commits only on the remote. */
export type GitBranch = {
  name: string;
  current: boolean;
  local: boolean;
  remote: boolean;
  ahead: number;
  behind: number;
  commits: GitCommit[];
};

/** Where the graph or the preview stands in a repo. ``import``: the
 *  graph is still the first scan of the default branch. */
export type GitSide = { branch: string; sha: string; source: 'checkout' | 'import' };

export type RepoGit = {
  repo: string;
  current: string;
  default: string;
  sha: string;
  dirty: boolean;
  /** Uncommitted paths. ``status`` is git's short code (``M``, ``??``, ``D``). */
  changes: { path: string; status: string }[];
  fetched_at: number | null;
  branches: GitBranch[];
  graph: GitSide | null;
  preview: GitSide | null;
  /** The branch the graph or Live is pinned to; ``null`` follows the chat. */
  graph_pin: string | null;
  live_pin: string | null;
};

/** Who reads a branch: the chat's checkout, the graph, Live. */
export type GitView = 'chat' | 'graph' | 'live';

/** ``GET /user/projects/{id}/git``. */
export type GitState = {
  repos: RepoGit[];
  graph_version: string | null;
  /** The server is redrawing the graph from the branches it should show. */
  graph_drawing?: boolean;
};

/** Évariste's check after a switch or pull. ``new_unmatched``: frontend
 *  calls that reached a route before the move and no longer do. */
export type GitCheck = {
  before: { nodes: number; routes: number; calls: number } | null;
  after: { nodes: number; routes: number; calls: number } | null;
  unmatched: number;
  new_unmatched: { from: string; repo: string; method: string | null; url: string | null; line: number | null }[];
  version: string | null;
};

export type GitMoveResult = {
  repos: { repo: string; ok: boolean; message: string; branch: string; sha: string }[];
  check: GitCheck | null;
  graph_rebuilt: boolean;
  preview_restarted: boolean;
  state: GitState;
};

export type WorkspaceState = {
  branch?: string | null;
  repos: WorkspaceRepoState[];
  preview_url?: string | null;
  /** Permanent public Live id — URL is always ``/p/{preview_hash}/``. */
  preview_hash?: string | null;
  preview_running: boolean;
  /** Why the last preview stopped: ``repo: last log line`` per app. */
  preview_errors?: string[];
  preview_apps?: PreviewApp[];
};

/** One table of the generated test database, with its first rows. */
export type TestTable = {
  name: string;
  model: string;
  columns: string[];
  rows: number;
  sample: Record<string, unknown>[];
};

export type TestDbMode = 'generated' | 'custom';

/** ``GET /user/projects/{id}/test-db``: the database previews run
 *  against. ``custom`` holds the team's variables with passwords
 *  masked; ``env_names`` is what a preview receives. */
export type TestDbView = {
  mode: TestDbMode;
  engine: string | null;
  url: string | null;
  built_at: number | null;
  tables: TestTable[];
  custom: Record<string, string>;
  env_names: string[];
};

export type DataKind = 'production' | 'test' | 'local' | 'generated';

/** One database a service points at; never carries credentials. */
export type DataSource = {
  service: string;
  var: string;
  file: string;
  engine: string;
  host: string;
  database: string;
  kind: DataKind;
  /** ``brief``: the team's description set the kind; ``detected``: a guess. */
  source: 'detected' | 'brief';
  role: string;
};

export type DataPlanRule = { match: string; kind: DataKind; role: string };

export type DataPlan = {
  summary: string;
  sources: DataPlanRule[];
  accounts: string;
  migrations: 'ask' | 'allowed' | 'never';
  rules: string[];
  /** True when production and test share one SQL server. */
  same_instance?: boolean | null;
  /** Model that read the brief; empty when keyword-only. */
  read_with?: string;
};

/** Body of ``PUT …/data-environment`` — uses the chat model when provided. */
export type DataEnvironmentUpdate = {
  brief: string;
  provider?: 'openai' | 'anthropic' | 'gemini';
  model?: string;
  llm_api_key?: string;
  same_instance?: boolean | null;
  patterns?: DataPlanRule[];
};

/** One language SDK row in Environment → Runtimes. */
export type RuntimeEntry = {
  language: string;
  label: string;
  version: string;
  detected: string | null;
  source: 'manual' | 'detected' | 'default';
  options: string[];
  installed: boolean;
  present: boolean;
};

export type RuntimesView = { runtimes: RuntimeEntry[] };

/** ``GET /user/projects/{id}/data-environment``. */
export type DataEnvironmentView = {
  brief: string;
  plan: DataPlan | null;
  sources: DataSource[];
  mode: TestDbMode;
  generated_tables: number;
  generated_at: number | null;
  same_instance?: boolean | null;
};

export type DbEngine = 'sqlserver' | 'postgres' | 'mysql' | 'sqlite';
/** ``open``: writes run; ``approve``: writes wait for a click in the chat; ``read``: refused. */
export type DbPolicy = 'open' | 'approve' | 'read';

/** ``service`` (a repo) reads this database from the variable ``var``. */
export type DbBinding = { service: string; var: string };

/** One named database. The connection string never comes back. */
export type DatabaseView = {
  id: string;
  name: string;
  engine: DbEngine;
  kind: 'production' | 'test';
  policy: DbPolicy;
  bindings: DbBinding[];
  notes: string;
  host: string;
  port: number | null;
  database: string;
  user: string;
  updated_at: number;
};

/** Body of ``POST`` / ``PUT …/databases``; leave ``url`` out to keep the sealed one. */
export type DatabaseUpsert = {
  name: string;
  url?: string;
  engine?: DbEngine;
  kind: 'production' | 'test';
  policy?: DbPolicy;
  bindings: DbBinding[];
  notes: string;
};

/** A Secrets connection string ready to import as a named database. */
export type DatabaseDiscoverItem = {
  var: string;
  service: string;
  engine: string;
  host: string;
  database: string;
  kind: 'production' | 'test' | 'local';
  imported: boolean;
  suggested_name: string;
};

export type DatabasesDiscoverView = { items: DatabaseDiscoverItem[] };

export type DatabaseImportItem = {
  var: string;
  name?: string;
  kind?: 'production' | 'test';
  notes?: string;
};

export type DatabaseCatalogsView = {
  host: string;
  engine: string;
  databases: string[];
};

export type DatabaseFromCatalog = {
  catalog: string;
  name: string;
  kind: 'production' | 'test';
  notes?: string;
  bindings?: DbBinding[];
};

export type DbApprovalStatus = 'pending' | 'approved' | 'rejected' | 'done' | 'failed';

/** A write or migration on a guarded database, as the chat card shows it. */
export type DbApprovalView = {
  id: string;
  database_id: string;
  database: string;
  kind: string;
  action: 'sql' | 'migrate';
  payload: { framework?: string; repo?: string; context?: string; command?: string; branch?: string };
  sql: string | null;
  reason: string;
  status: DbApprovalStatus;
  result: { ok?: boolean; error?: string; summary?: string; output?: string; affected?: number } | null;
  requested_by: string | null;
  decided_by: string | null;
  created_at: number;
  decided_at: number | null;
};

/** ``GET /user/projects/{id}/databases``. */
export type DatabasesView = {
  databases: DatabaseView[];
  services: string[];
  approvals: DbApprovalView[];
};

/** ``POST …/databases/{id}/sql``. */
export type SqlResult = {
  database: string;
  status: 'ok' | 'approval_required';
  columns: string[];
  rows: unknown[][];
  row_count: number;
  truncated: boolean;
  affected: number;
  ms: number;
  committed: boolean;
  approval_id: string | null;
  message: string;
};

/** One detected env key for a service (value masked). */
export type EnvironmentVarCategory = 'connection' | 'url' | 'secret' | 'other';

export type EnvironmentVar = {
  name: string;
  value: string | null;
  /** File or mechanism that declared the name (never the disk value). */
  source: string;
  is_set: boolean;
  /** Friendly label, e.g. ``Login Db (database)``. */
  label?: string;
  category?: EnvironmentVarCategory;
  /** Sibling Live service this URL should target (slug). */
  live_service?: string | null;
  /** Value Live injects (``http://127.0.0.1:{port}`` / public Live path). */
  live_url?: string | null;
};

export type EnvironmentApp = {
  repo: string;
  role: 'frontend' | 'backend' | 'mobile' | 'unknown';
  kind: string | null;
  routes: string[];
  expected_keys: string[];
  missing_keys: string[];
  vars: EnvironmentVar[];
  /** Hardcoded Live launch command (docs→LLM + URL-tested), when known. */
  launch_cmd?: string | null;
  health_path?: string | null;
  recipe_source?: string | null;
  recipe_verified?: boolean;
  /** Fly.io app & primary region detected from ``fly.toml``, when present. */
  fly_app?: string | null;
  fly_region?: string | null;
};

export type FlyDeployItem = {
  repo: string;
  app?: string | null;
  region?: string | null;
  ok: boolean;
  url?: string | null;
  synced_keys: string[];
  message: string;
};

export type FlyDeployResult = {
  ok: boolean;
  deployments: FlyDeployItem[];
};

/** Front→back HTTP edge from the graph (kept on the wire; UI uses vars). */
export type EnvironmentLink = {
  from_repo: string;
  to_repo: string;
  route: string;
};

/** ``GET /user/projects/{id}/environment`` — DB + sealed vars per service. */
export type EnvironmentView = {
  mode: TestDbMode;
  engine: string | null;
  url: string | null;
  built_at: number | null;
  tables: TestTable[];
  custom: Record<string, string>;
  applied: Record<string, string>;
  applied_names: string[];
  apps: EnvironmentApp[];
  links: EnvironmentLink[];
  sources: string[];
  preview_restarted?: boolean;
  /** URL vars auto-rewritten onto sibling Live bases on this call. */
  live_url_changes?: string[];
};

// Server-side rescan (clone + scan) — one row per attempted repo.
// ``status`` is a literal union so the UI's pill colour-coding
// stays exhaustive.
export type RescanRepoRow = {
  repo_id: string;
  repo_name: string;
  provider: string | null;
  status: 'ok' | 'skipped' | 'error';
  message: string;
  nodes_added: number;
};

export type RescanResponse = {
  snapshot_version: string | null;
  nodes: number;
  edges: number;
  per_repo: RescanRepoRow[];
};

// ---------------------------------------------------------------------------
// Integrations — OAuth providers.
// ---------------------------------------------------------------------------

export type GitIntegrationProvider = 'github' | 'bitbucket';
export type IntegrationProvider = GitIntegrationProvider | 'sentry';

/** Return of ``GET /user/integrations/{provider}/connect``. */
export interface OAuthStart {
  url: string;
}

/** Dashboard projection — NEVER includes ``access_token``. */
export type Integration = {
  id: string;
  provider: IntegrationProvider;
  user_login: string | null;
  scopes: string | null;
  connected_at: number;
  expires_at: number | null;
};

export type SentryOrg = {
  slug: string;
  name: string;
  region_url: string;
};

export type SentryConnectResponse = {
  provider: 'sentry';
  user_login: string | null;
  orgs: SentryOrg[];
};

export type SentryFeedbackItem = {
  id: string;
  short_id: string;
  org_slug: string;
  project_slug: string;
  title: string;
  message: string;
  status: string;
  reporter_name: string | null;
  reporter_email: string | null;
  page_url: string | null;
  issue_url: string;
  replay_url: string | null;
  created_at: string;
};

export type SentryFeedbackResponse = {
  provider: 'sentry';
  orgs: SentryOrg[];
  items: SentryFeedbackItem[];
};

export type ProviderRepo = {
  full_name: string;
  name: string;
  private: boolean;
  default_branch: string;
  html_url: string | null;
  provider: IntegrationProvider;
};

export type ProviderReposResponse = {
  provider: IntegrationProvider;
  repos: ProviderRepo[];
  /** GitHub orgs that keep their repos from Évariste until an owner approves it. */
  hidden_orgs: string[];
  /** GitHub's page where the user adds an account or org (or requests it from an owner). */
  grant_url: string | null;
  /** False on an OAuth App grant made before ``read:org``: reconnect to see private orgs. */
  sees_private_orgs: boolean;
};

