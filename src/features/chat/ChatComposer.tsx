/**
 * Composer input, model picker, and generation controls for ``<ChatPane />``.
 *
 * ``ComposerBox`` owns the live ``text`` draft state so every keystroke
 * re-renders only this small textarea & send button instead of the entire
 * transcript and every ReactMarkdown bubble.
 */
import { forwardRef, memo, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUp,
  Brain,
  ChevronsUp,
  ListPlus,
  Loader2,
  Plug,
  SlidersHorizontal,
  Square,
} from 'lucide-react';

import type { ChatMode, LLMProvider } from '../../api/types';
import { ROUTES } from '../../routes';
import { ProviderLogo } from '../../ui/ProviderLogo';
import {
  ALL_PROVIDERS,
  HOSTED_PROVIDERS,
  LLM_MODELS,
  PROVIDER_LABELS,
  REASONING_LEVELS,
  modelInfo,
  providerForModel,
  type GenSettings,
} from '../llm/catalog';
import { loadDraft, saveDraft } from './chatStore';
import { MODES } from './modes';
import { PillMenu, type PillGroup } from './PillMenu';

export type ComposerHandle = {
  focus: () => void;
  setText: (text: string) => void;
};

/**
 * Isolated composer input + action buttons.
 * Keeping ``text`` state here ensures every keystroke re-renders ONLY this
 * tiny textarea & send button instead of the entire ChatPane and every
 * ReactMarkdown MessageBubble.
 */
export const ComposerBox = forwardRef<ComposerHandle, {
  projectId: string;
  chatId: string;
  mode: ChatMode;
  busy: boolean;
  hasQueue: boolean;
  uploading: number;
  stopping: boolean;
  onSubmit: (text: string, toTop: boolean) => boolean;
  onStop: () => void;
  onPasteFiles: (files: File[]) => void;
  controls: React.ReactNode;
}>(function ComposerBox(
  {
    projectId,
    chatId,
    mode,
    busy,
    hasQueue,
    uploading,
    stopping,
    onSubmit,
    onStop,
    onPasteFiles,
    controls,
  },
  ref,
) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [text, setText] = useState(() => loadDraft(projectId, chatId));

  // Reload the per-chat draft only when switching project or active chat.
  useEffect(() => {
    setText(loadDraft(projectId, chatId));
  }, [projectId, chatId]);

  // Persist drafts to a tiny dedicated localStorage key — never touches chat history.
  useEffect(() => {
    const timer = window.setTimeout(() => saveDraft(projectId, chatId, text), 300);
    return () => window.clearTimeout(timer);
  }, [projectId, chatId, text]);

  useImperativeHandle(ref, () => ({
    focus: () => textareaRef.current?.focus(),
    setText: (next: string) => {
      setText(next);
      saveDraft(projectId, chatId, next);
    },
  }), [projectId, chatId]);

  const hasText = text.trim() !== '';

  return (
    <>
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          // A pasted screenshot arrives as a file, not as text.
          const files = [...e.clipboardData.files];
          if (files.length === 0) return;
          e.preventDefault();
          onPasteFiles(files);
        }}
        onKeyDown={(e) => {
          // Enter sends, Shift+Enter is a newline. A paste never
          // fires keydown, so multi-line snippets stay intact.
          // ``isComposing``: Enter that confirms an IME word
          // (Japanese, Chinese…) must not send.
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (uploading === 0) onSubmit(text, e.metaKey || e.ctrlKey);
        }}
        placeholder={busy
          ? 'Queue a follow-up (Enter · ⌘Enter to send next above queue)'
          : `${MODES[mode].placeholder} (Enter to send, Shift+Enter for a new line)`}
        className="
          block w-full resize-none bg-transparent px-3 pt-2.5 pb-1
          text-[13px] text-brand-text placeholder:text-brand-mute
          focus:outline-none disabled:cursor-not-allowed
        "
        rows={2}
      />
      <div className="flex items-center gap-1.5 px-2 pb-2">
        {controls}
        {busy && (
          <button
            type="button"
            disabled={stopping}
            title="Stop the running job"
            aria-label="Stop running job"
            onClick={onStop}
            className="
              h-7 px-2.5 rounded-full flex items-center gap-1.5 flex-shrink-0 text-[11px] font-medium
              border border-brand-danger/50 bg-brand-danger/15 text-brand-danger
              hover:bg-brand-danger hover:text-white transition-colors disabled:opacity-50
            "
          >
            {stopping
              ? <Loader2 size={11} className="animate-spin" />
              : <Square size={9} fill="currentColor" />}
            <span>{stopping ? 'Stopping' : 'Stop'}</span>
          </button>
        )}
        {busy && hasQueue && hasText && (
          <button
            type="button"
            disabled={uploading > 0}
            title="Send next: place at the top of the queue, above existing queued messages (⌘Enter)"
            aria-label="Send next above queue"
            onClick={() => onSubmit(text, true)}
            className="
              h-7 px-2 rounded-full flex items-center gap-1 flex-shrink-0 text-[11px]
              border border-brand-accent/60 bg-brand-accent/15 text-brand-violet
              hover:bg-brand-violet hover:text-brand-ink transition-colors
            "
          >
            <ChevronsUp size={12} /> Next
          </button>
        )}
        {(!busy || hasText) && (
          <button
            type="button"
            disabled={uploading > 0 || !hasText}
            title={
              !hasText ? 'Type a question'
                : uploading > 0 ? 'Uploading files…'
                  : busy ? 'Queue: runs when this turn ends (Enter)' : 'Send (Enter)'
            }
            aria-label={busy ? 'Queue' : 'Send'}
            onClick={() => onSubmit(text, false)}
            className="
              w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0
              bg-brand-accent text-white hover:bg-brand-violet hover:text-brand-ink
              disabled:bg-white/[0.06] disabled:text-brand-mute transition-colors
            "
          >
            {busy ? <ListPlus size={14} strokeWidth={2.5} /> : <ArrowUp size={14} strokeWidth={2.5} />}
          </button>
        )}
      </div>
    </>
  );
});

/** Model picker, the same pill as the mode picker: models grouped by
 *  provider, a provider that cannot run dimmed. Évariste's models come
 *  first: on the user's OpenRouter key when there is one, else on credits
 *  (``hosted`` says whether any is left). With nothing usable the pill is
 *  disabled and "Connect a key" / "Buy credits" links sit beside it. */
export const ModelPicker = memo(function ModelPicker({
  model,
  connected,
  hosted,
  onModel,
}: {
  model: string;
  connected: string[];
  hosted: boolean;
  onModel: (id: string) => void;
}) {
  const own = (p: LLMProvider) => connected.includes(p);
  const onServer = (p: LLMProvider) => HOSTED_PROVIDERS.includes(p) && !own(p);
  const usable = (p: LLMProvider) => own(p) || (onServer(p) && hosted);
  const hasAnyKey = ALL_PROVIDERS.some(usable);
  const provider = providerForModel(model);
  const groups: PillGroup<string>[] = ALL_PROVIDERS.map((p) => ({
    label: onServer(p) ? 'Évariste' : PROVIDER_LABELS[p],
    note: own(p) ? 'your key' : !onServer(p) ? 'not connected' : hosted ? 'server key' : 'not configured',
    options: LLM_MODELS[p].map((m) => ({
      value: m.id,
      label: m.label,
      icon: <ProviderLogo provider={p} size={12} />,
      disabled: !usable(p),
    })),
  }));
  return (
    <div className="flex items-center gap-2 min-w-0">
      <PillMenu
        value={model}
        onChange={onModel}
        disabled={!hasAnyKey}
        title={hasAnyKey ? 'Pick a model' : 'Connect a key in LLM Keys'}
        icon={provider ? <ProviderLogo provider={provider} size={11} /> : undefined}
        label={modelInfo(model)?.label ?? model}
        groups={groups}
        width={260}
        footer={
          <Link
            to={ROUTES.INTEGRATIONS}
            className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[11px] text-brand-mute hover:text-brand-text hover:bg-brand-accent/15"
          >
            <Plug size={11} /> Manage keys in LLM Keys
          </Link>
        }
      />
      {!hasAnyKey && (
        <Link
          to={ROUTES.INTEGRATIONS}
          className="
            text-[10px] text-brand-violet hover:underline whitespace-nowrap
            inline-flex items-center gap-1
          "
        >
          <Plug size={10} /> Connect a key
        </Link>
      )}
    </div>
  );
});

const REASONING: Record<GenSettings['reasoning'], { label: string; hint: string }> = {
  off:    { label: 'No reasoning', hint: 'Answers right away' },
  low:    { label: 'Low',          hint: 'A short think first' },
  medium: { label: 'Medium',       hint: 'Thinks before answering' },
  high:   { label: 'High',         hint: 'Longest think, slowest and costliest' },
};

/** Reasoning level inline; temperature behind a small panel, only for
 *  models that take one. */
export function GenControls({
  model,
  gen,
  onChange,
}: {
  model: string;
  gen: GenSettings;
  onChange: (g: GenSettings) => void;
}) {
  const [open, setOpen] = useState(false);
  const info = modelInfo(model);
  return (
    <div className="relative flex items-center gap-1">
      {info?.reasoning && (
        <PillMenu
          value={gen.reasoning}
          onChange={(reasoning) => onChange({ ...gen, reasoning })}
          title="Reasoning effort"
          icon={<Brain size={11} />}
          label={REASONING[gen.reasoning].label}
          width={220}
          groups={[{
            label: 'Reasoning',
            options: REASONING_LEVELS.map((r) => ({ value: r, ...REASONING[r] })),
          }]}
        />
      )}
      {info?.temperature && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          title="Temperature"
          className={`h-6 inline-flex items-center gap-1 rounded-full px-2 text-[11px] text-brand-text hover:bg-white/[0.09] ${open ? 'bg-white/[0.09]' : 'bg-white/[0.05]'}`}
        >
          <SlidersHorizontal size={11} className="text-brand-violet" />
          <span className="tabular-nums">{gen.temperature.toFixed(1)}</span>
        </button>
      )}
      {open && info?.temperature && (
        <div className="absolute bottom-full left-0 z-30 mb-1 w-56 rounded-lg border border-brand-border bg-brand-panel-raised p-3 shadow-elev-2">
          <label className="block">
            <span className="flex justify-between text-[11px] text-brand-mute">
              Temperature <span className="font-mono text-brand-text">{gen.temperature.toFixed(1)}</span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.1}
              value={gen.temperature}
              onChange={(e) => onChange({ ...gen, temperature: Number(e.target.value) })}
              className="mt-1 w-full accent-[#8b7cff]"
            />
          </label>
        </div>
      )}
    </div>
  );
}
