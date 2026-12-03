/**
 * LLM catalog + BYOK key storage.
 *
 * Two things live here:
 *
 * 1. ``LLM_MODELS`` — the static per-provider list of models the
 *    user can pick in the chat composer. Models are *chosen*, not
 *    typed, so we need a canonical list. Keeping it in a single
 *    file (rather than fetched from the backend) means an offline
 *    frontend still boots cleanly, and we can refresh the catalog
 *    with a frontend-only PR when a provider ships a new model.
 *
 * 2. ``getProviderKey`` / ``setProviderKey`` / ``connectedProviders``
 *    — BYOK key storage keyed per provider. Keys live in
 *    ``localStorage`` ONLY. They never touch the server at rest;
 *    they're sent on each ``POST /user/projects/{id}/ask`` body in
 *    the ``llm_api_key`` field, same as before. The *location where
 *    the user enters them* moved to the Integrations page (so the
 *    chat only picks models), hence this module.
 *
 * The legacy single-key storage (``evariste.llm.key`` paired with
 * ``evariste.llm.provider``) is read once at module load and
 * migrated to the per-provider shape via :func:`_migrateLegacyKey`
 * so an existing user doesn't have to re-paste their key after this
 * ship.
 */
import type { ChatProvider, LLMProvider, ReasoningLevel } from '../../api/types';

// ────────────────────────────────────────────────────────────────────
// Model catalog
// ────────────────────────────────────────────────────────────────────

/** One entry in the picker.  ``id`` is what we send to the backend
 *  on the ``model`` field of ``AskRequest``; ``label`` is the
 *  human-readable name shown in the dropdown. */
export interface LLMModel {
  readonly id: string;
  readonly label: string;
  /** Accepts a reasoning level (Claude effort, OpenAI reasoning_effort,
   *  Gemini thinking budget). */
  readonly reasoning?: boolean;
  /** Accepts ``temperature``. Claude 4.7+ and reasoning models do not. */
  readonly temperature?: boolean;
}

/** Static catalog of pick-able models per provider.
 *
 *  Design notes:
 *
 *  * Order within each provider is "newest / most-capable first" —
 *    the first entry becomes the default on provider connect.
 *  * We don't list EVERY historical model (e.g. no ``gpt-3.5``).
 *    If a user wants an older model, they can still send it via
 *    the API directly; the UI's job is to narrow the choice to
 *    "the models you'd actually want".
 *  * Adding a model is a one-line change here — intentional, so
 *    we can keep the catalog current with provider rollouts
 *    without touching the chat component.
 */
export const LLM_MODELS: Record<LLMProvider, readonly LLMModel[]> = {
  // OpenRouter ids are ``vendor/model``. This list stands in until the
  // server's own arrives (:func:`setHostedModels`).
  openrouter: [
    { id: 'anthropic/claude-sonnet-5.5',  label: 'Claude Sonnet 5.5',   reasoning: true },
    { id: 'anthropic/claude-opus-5.5',    label: 'Claude Opus 5.5',     reasoning: true },
    { id: 'anthropic/claude-haiku-5.5',   label: 'Claude Haiku 5.5',    reasoning: true },
    { id: 'anthropic/claude-fable-5.2',   label: 'Claude Fable 5.2',    reasoning: true },
    { id: 'openai/gpt-6.2-sol',           label: 'GPT-6.2 Sol',         reasoning: true },
    { id: 'openai/gpt-6-luna',            label: 'GPT-6 Luna',          reasoning: true },
    { id: 'google/gemini-4-carbon',       label: 'Gemini 4 Carbon',     reasoning: true },
    { id: 'x-ai/grok-4.7',                label: 'Grok 4.7',            reasoning: true },
    { id: 'qwen/qwen4-max',               label: 'Qwen4 Max',           reasoning: true },
    { id: 'deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash', reasoning: true },
  ],
  openai: [
    { id: 'gpt-4o',        label: 'GPT-4o',      temperature: true },
    { id: 'gpt-4o-mini',   label: 'GPT-4o mini', temperature: true },
    { id: 'o1-preview',    label: 'o1-preview' },
    { id: 'o1-mini',       label: 'o1-mini' },
  ],
  anthropic: [
    { id: 'claude-opus-5-5',            label: 'Claude Opus 5.5',   reasoning: true },
    { id: 'claude-sonnet-5-5',          label: 'Claude Sonnet 5.5', reasoning: true },
    { id: 'claude-haiku-5-5',           label: 'Claude Haiku 5.5',  reasoning: true },
    { id: 'claude-fable-5-1',           label: 'Claude Fable 5.1',  reasoning: true },
  ],
  gemini: [
    { id: 'gemini-2.0-flash',           label: 'Gemini 2.0 Flash',  temperature: true },
    { id: 'gemini-1.5-pro-latest',      label: 'Gemini 1.5 Pro',    temperature: true },
    { id: 'gemini-1.5-flash-latest',    label: 'Gemini 1.5 Flash',  temperature: true },
  ],
};

/** The models Évariste offers on its key, from ``GET /user/billing/hosted-models``.
 *  An empty list (a server without the key) keeps the list above. */
export function setHostedModels(
  models: readonly { id: string; label: string; reasoning: boolean }[],
): void {
  if (!models.length) return;
  LLM_MODELS.openrouter = models.map((m) => ({ id: m.id, label: m.label, reasoning: m.reasoning }));
}

/** Human-readable provider name, for pill labels + settings tiles.
 *  Centralising this means every surface stays consistent (the chat
 *  pill, the integrations tile, future admin screens). */
export const PROVIDER_LABELS: Readonly<Record<LLMProvider, string>> = {
  openrouter: 'OpenRouter',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Gemini',
};

/** Every provider the catalog knows about, in display order. The
 *  Integrations page iterates this to render tiles — ordering here
 *  controls the ordering there. */
export const ALL_PROVIDERS: readonly LLMProvider[] = ['openrouter', 'openai', 'anthropic', 'gemini'];

/** Providers Évariste can run on its configured server key when the user has none. */
export const HOSTED_PROVIDERS: readonly LLMProvider[] = ['openrouter'];

/** Default model for a provider — first entry in the catalog, chosen
 *  as "the newest / most-capable" by the sort rule above. */
export function defaultModelFor(provider: LLMProvider): LLMModel {
  return LLM_MODELS[provider][0] as LLMModel;
}

/** Reverse lookup: given a model id, which provider owns it? */
export function providerForModel(modelId: string): ChatProvider | null {
  for (const provider of ALL_PROVIDERS) {
    if (LLM_MODELS[provider].some((m) => m.id === modelId)) {
      return provider;
    }
  }
  if (modelId.includes('/')) return 'openrouter';
  return null;
}

// ────────────────────────────────────────────────────────────────────
// Per-provider BYOK key storage
// ────────────────────────────────────────────────────────────────────
// Keys live under ``evariste.llm.<provider>.key``. We keep them
// scoped per-provider rather than one global key so the user can
// have (say) an OpenAI key AND an Anthropic key connected at the
// same time and switch models without re-pasting.

const _KEY_PREFIX = 'evariste.llm.';
const _KEY_SUFFIX = '.key';

function _storageKey(provider: LLMProvider): string {
  return `${_KEY_PREFIX}${provider}${_KEY_SUFFIX}`;
}

/** Read the BYOK key for one provider, or ``''`` if unset.
 *  Returning ``''`` rather than ``null`` lets call sites do a
 *  simple falsy check (``if (!key)``) without a null coalesce. */
export function getProviderKey(provider: LLMProvider): string {
  try {
    return localStorage.getItem(_storageKey(provider)) ?? '';
  } catch {
    // ``localStorage`` throws when disabled (private browsing on
    // Safari, SSR hydration mismatches, …).  Falling back to
    // "no key" means the UI still renders; the user will see the
    // "Connect in Integrations" nudge instead of a crash.
    return '';
  }
}

/** Persist a key for one provider.  Empty string clears it (callers
 *  typically go through :func:`clearProviderKey` for intent). */
export function setProviderKey(provider: LLMProvider, key: string): void {
  try {
    if (key.trim() === '') {
      localStorage.removeItem(_storageKey(provider));
    } else {
      localStorage.setItem(_storageKey(provider), key.trim());
    }
  } catch {
    // Non-fatal — a disabled localStorage means we just don't
    // persist. The in-memory state in the Integrations page will
    // still reflect what the user typed for this session.
  }
}

/** Explicit clear — same as ``setProviderKey(p, '')`` but reads
 *  better at call sites that mean "disconnect this provider". */
export function clearProviderKey(provider: LLMProvider): void {
  setProviderKey(provider, '');
}

/** List every provider that currently has a non-empty key.  Used by
 *  the chat's model picker to decide which optgroups are enabled
 *  and by the Integrations page to show per-tile status. */
export function connectedProviders(): LLMProvider[] {
  return ALL_PROVIDERS.filter((p) => getProviderKey(p) !== '');
}

// ────────────────────────────────────────────────────────────────────
// One-shot legacy migration
// ────────────────────────────────────────────────────────────────────
// Pre-rework: a single ``evariste.llm.key`` paired with
// ``evariste.llm.provider`` held the one active key.  Users on the
// old shape should NOT have to re-paste on upgrade.

const _LEGACY_KEY_STORAGE = 'evariste.llm.key';
const _LEGACY_PROVIDER_STORAGE = 'evariste.llm.provider';

/** Migrate the legacy single-key storage into the per-provider
 *  shape.  Idempotent: once the legacy slot is cleared, re-running
 *  is a no-op.  Called at module load so by the time any component
 *  queries :func:`connectedProviders` the migration has happened. */
function _migrateLegacyKey(): void {
  try {
    const legacyKey = localStorage.getItem(_LEGACY_KEY_STORAGE);
    const legacyProvider = localStorage.getItem(_LEGACY_PROVIDER_STORAGE);
    if (!legacyKey || !legacyProvider) return;
    if (!(ALL_PROVIDERS as readonly string[]).includes(legacyProvider)) return;
    // Only copy if the destination is empty — if the user already
    // has a per-provider key, respect it (someone could re-paste
    // on a dev build before the legacy slot cleared on the main
    // build; last-write-wins would be wrong here).
    const typed = legacyProvider as LLMProvider;
    if (getProviderKey(typed) === '') {
      setProviderKey(typed, legacyKey);
    }
    localStorage.removeItem(_LEGACY_KEY_STORAGE);
    localStorage.removeItem(_LEGACY_PROVIDER_STORAGE);
  } catch {
    // ignore — see getProviderKey rationale.
  }
}

_migrateLegacyKey();

// ────────────────────────────────────────────────────────────────────
// Picked-model storage
// ────────────────────────────────────────────────────────────────────
// Separate from provider keys because it isn't a secret and because
// it survives disconnecting one provider and connecting another.
// Default is the newest OpenAI model (chosen arbitrarily — if the
// user hasn't connected anything yet, the picker is disabled and
// this value never gets used).

const _MODEL_STORAGE = 'evariste.llm.model';

/** The last-picked model id, falling back to the first connected
 *  provider's default, or the OpenAI default if nothing's connected
 *  yet.  Called by ChatPane as its ``useState`` initialiser. */
export function initialModelId(): string {
  const stored = (() => {
    try { return localStorage.getItem(_MODEL_STORAGE); } catch { return null; }
  })();
  if (stored && providerForModel(stored) !== null) return stored;
  const connected = connectedProviders();
  const fallbackProvider = connected[0] ?? HOSTED_PROVIDERS[0] ?? 'openai';
  return defaultModelFor(fallbackProvider).id;
}

/** Persist the picked model id for next session. */
export function rememberModel(id: string): void {
  try { localStorage.setItem(_MODEL_STORAGE, id); } catch { /* ignore */ }
}

/** Catalog entry for an id, or ``undefined`` when it is not listed. */
export function modelInfo(id: string): LLMModel | undefined {
  for (const provider of ALL_PROVIDERS) {
    const hit = LLM_MODELS[provider].find((m) => m.id === id);
    if (hit) return hit;
  }
  if (id.includes('/')) return { id, label: id.slice(id.indexOf('/') + 1) };
  return undefined;
}

// ────────────────────────────────────────────────────────────────────
// Generation settings
// ────────────────────────────────────────────────────────────────────
// One set for every model; fields a model does not accept are dropped
// at send time (see :func:`paramsFor`).

export interface GenSettings {
  reasoning: ReasoningLevel;
  temperature: number;
}

export const REASONING_LEVELS: readonly ReasoningLevel[] = ['off', 'low', 'medium', 'high'];

const _GEN_STORAGE = 'evariste.llm.settings';
const _GEN_DEFAULT: GenSettings = { reasoning: 'medium', temperature: 0.7 };

export function loadGenSettings(): GenSettings {
  try {
    const raw = localStorage.getItem(_GEN_STORAGE);
    return raw ? { ..._GEN_DEFAULT, ...(JSON.parse(raw) as Partial<GenSettings>) } : _GEN_DEFAULT;
  } catch {
    return _GEN_DEFAULT;
  }
}

export function saveGenSettings(s: GenSettings): void {
  try { localStorage.setItem(_GEN_STORAGE, JSON.stringify(s)); } catch { /* ignore */ }
}

/** The request fields this model accepts, from the saved settings. */
export function paramsFor(modelId: string, s: GenSettings): {
  reasoning: ReasoningLevel;
  temperature?: number;
} {
  const info = modelInfo(modelId);
  return {
    reasoning: info?.reasoning ? s.reasoning : 'off',
    ...(info?.temperature ? { temperature: s.temperature } : {}),
  };
}
