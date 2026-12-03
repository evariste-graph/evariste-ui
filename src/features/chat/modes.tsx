/**
 * Chat modes, as in Cursor: Agent edits, Ask and Plan only read, Debug
 * finds the root cause before it fixes. The server enforces read-only
 * (no write tools, stray edits stashed); this file only names and picks.
 */
import {
  Bug, Infinity as InfinityIcon, ListChecks, MessageCircleQuestion, type LucideIcon,
} from 'lucide-react';

import type { ChatMode } from '../../api/types';
import { PillMenu } from './PillMenu';

type ModeInfo = {
  label: string;
  hint: string;
  placeholder: string;
  icon: LucideIcon;
};

export const MODES: Record<ChatMode, ModeInfo> = {
  agent: { label: 'Agent', hint: 'Edits the code on a branch', icon: InfinityIcon,
           placeholder: 'Ask Évariste to change something…' },
  ask:   { label: 'Ask', hint: 'Reads and answers, never edits', icon: MessageCircleQuestion,
           placeholder: 'Ask about this project…' },
  plan:  { label: 'Plan', hint: 'A plan to approve before any edit', icon: ListChecks,
           placeholder: 'Describe what to build…' },
  debug: { label: 'Debug', hint: 'Root cause first, then the smallest fix', icon: Bug,
           placeholder: 'Describe the bug and how it shows…' },
};

export const MODE_ORDER: readonly ChatMode[] = ['agent', 'ask', 'plan', 'debug'];

/** Ask and Plan never change files, so they read the current branches. */
export const editsFiles = (mode: ChatMode): boolean => mode === 'agent' || mode === 'debug';

const _MODE_STORAGE = 'evariste.chat.mode';

export function loadMode(): ChatMode {
  const saved = localStorage.getItem(_MODE_STORAGE);
  return (MODE_ORDER as readonly string[]).includes(saved ?? '') ? (saved as ChatMode) : 'agent';
}

export function saveMode(mode: ChatMode): void {
  localStorage.setItem(_MODE_STORAGE, mode);
}

export function ModePicker({ mode, onMode, disabled }: {
  mode: ChatMode;
  onMode: (mode: ChatMode) => void;
  disabled?: boolean;
}) {
  const Icon = MODES[mode].icon;
  return (
    <PillMenu
      value={mode}
      onChange={onMode}
      disabled={disabled}
      title={MODES[mode].hint}
      icon={<Icon size={11} />}
      label={MODES[mode].label}
      groups={[{
        options: MODE_ORDER.map((m) => {
          const Item = MODES[m].icon;
          return { value: m, label: MODES[m].label, hint: MODES[m].hint, icon: <Item size={13} /> };
        }),
      }]}
    />
  );
}
