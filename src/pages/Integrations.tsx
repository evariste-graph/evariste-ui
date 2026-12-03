/**
 * LLM Providers configuration page (BYOK · browser-only).
 *
 * Keys are stored in the browser's localStorage and sent directly on local
 * chat requests.
 */
import { useState } from 'react';
import { Key, Plug, Trash2 } from 'lucide-react';

import type { LLMProvider } from '../api/types';
import {
  ALL_PROVIDERS as ALL_LLM_PROVIDERS,
  PROVIDER_LABELS as LLM_PROVIDER_LABELS,
  clearProviderKey as clearLLMKey,
  getProviderKey as getLLMKey,
  setProviderKey as setLLMKey,
} from '../features/llm/catalog';
import { Button } from '../ui/Button';
import { PageHeader } from '../ui/PageHeader';
import { PROVIDER_TILE, ProviderLogo } from '../ui/ProviderLogo';
import { Pill } from '../ui/Pill';

interface LLMProviderConfig {
  id: LLMProvider;
  blurb: string;
  placeholder: string;
}

const _LLM_PROVIDER_CONFIG: Record<LLMProvider, LLMProviderConfig> = {
  openrouter: {
    id: 'openrouter',
    blurb: 'One key for Claude, GPT, Gemini, Grok, DeepSeek, and Qwen.',
    placeholder: 'sk-or-…',
  },
  openai: {
    id: 'openai',
    blurb: 'Chat with GPT-4o and the o-series models.',
    placeholder: 'sk-…',
  },
  anthropic: {
    id: 'anthropic',
    blurb: 'Chat with Claude Sonnet and Opus models.',
    placeholder: 'sk-ant-…',
  },
  gemini: {
    id: 'gemini',
    blurb: 'Chat with Gemini Flash and Pro models.',
    placeholder: 'AIza…',
  },
};

export function IntegrationsPage() {
  const [tick, setTick] = useState(0);
  const bump = () => setTick((t) => t + 1);

  return (
    <div className="max-w-4xl mx-auto">
      <PageHeader
        title="LLM Providers"
        subtitle="Configure your API keys (OpenRouter, OpenAI, Anthropic, Gemini) for local ChatPane turns."
      />

      <section className="mt-6">
        <h3 className="section-head mb-2 flex items-center gap-2">
          <Key size={13} />
          <span>LLM providers</span>
          <Pill variant="neutral">BYOK · browser-only</Pill>
        </h3>
        <p className="text-[11px] text-brand-mute mb-3">
          Keys are stored in this browser's local storage and used only when you run a ChatPane turn.
        </p>
        <div className="surface divide-y divide-brand-border">
          {ALL_LLM_PROVIDERS.map((p) => (
            <LLMProviderRow
              key={`${p}-${tick}`}
              cfg={_LLM_PROVIDER_CONFIG[p]}
              onChanged={bump}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

function LLMProviderRow({
  cfg,
  onChanged,
}: {
  cfg: LLMProviderConfig;
  onChanged: () => void;
}) {
  const existing = getLLMKey(cfg.id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  function save(e?: React.FormEvent) {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    setLLMKey(cfg.id, trimmed);
    setDraft('');
    setEditing(false);
    onChanged();
  }

  function disconnect() {
    if (!window.confirm(`Remove the ${LLM_PROVIDER_LABELS[cfg.id]} key?`)) return;
    clearLLMKey(cfg.id);
    onChanged();
  }

  const connected = existing !== '';
  const preview = connected ? `…${existing.slice(-4)}` : null;

  return (
    <div className="flex items-center gap-3 p-3">
      <div className={['flex items-center justify-center w-8 h-8 rounded-md border flex-shrink-0', PROVIDER_TILE[cfg.id]].join(' ')}>
        <ProviderLogo provider={cfg.id} size={16} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium text-brand-text text-[13px]">{LLM_PROVIDER_LABELS[cfg.id]}</span>
          {connected && <Pill variant="success" dot="solid">connected</Pill>}
          {connected && preview && (
            <span className="font-mono text-[11px] text-brand-mute">{preview}</span>
          )}
        </div>
        <p className="text-[11px] text-brand-mute">{cfg.blurb}</p>
        {editing && (
          <form onSubmit={save} className="mt-2 flex items-center gap-2">
            <input
              autoFocus
              type="password"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={cfg.placeholder}
              className="input !py-1 font-mono flex-1 max-w-sm"
            />
            <Button type="submit" variant="primary" size="sm" disabled={draft.trim() === ''}>
              Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setEditing(false);
                setDraft('');
              }}
            >
              Cancel
            </Button>
          </form>
        )}
      </div>
      {!editing && (
        <div className="flex gap-1.5 flex-shrink-0">
          {connected ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                Replace
              </Button>
              <Button variant="danger" size="sm" icon={<Trash2 size={12} />} onClick={disconnect}>
                Disconnect
              </Button>
            </>
          ) : (
            <Button variant="primary" size="sm" icon={<Plug size={12} />} onClick={() => setEditing(true)}>
              Connect
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
