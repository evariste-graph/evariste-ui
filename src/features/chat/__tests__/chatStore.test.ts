import { beforeEach, describe, expect, it } from 'vitest';

import type { ChatTurnState } from '@evariste/ui-core/api/types';
import {
  createChat,
  flushSavedChats,
  getActiveChatId,
  getChat,
  hydrateProjectChatsFromTurns,
  loadDraft,
  saveDraft,
  updateChat,
} from '@evariste/ui-core/features/chat/chatStore';

describe('chatStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('isolates composer drafts into dedicated localStorage keys without touching chat history', () => {
    const projectId = 'proj-draft-iso';
    const chatId = getActiveChatId(projectId);

    saveDraft(projectId, chatId, 'Fix the preview proxy timeout');
    expect(loadDraft(projectId, chatId)).toBe('Fix the preview proxy timeout');
    expect(localStorage.getItem(`evariste.draft.${projectId}.${chatId}`)).toBe(
      'Fix the preview proxy timeout',
    );
    // Writing a draft must not serialize the full chats payload.
    expect(localStorage.getItem(`evariste.chats.${projectId}`)).toBeNull();

    // Clearing the draft removes the dedicated key.
    saveDraft(projectId, chatId, '');
    expect(localStorage.getItem(`evariste.draft.${projectId}.${chatId}`)).toBeNull();
    expect(loadDraft(projectId, chatId)).toBe('');
  });

  it('strips heavy diff patches and trims old traces when flushing to localStorage', () => {
    const projectId = 'proj-lean-state';
    const chatId = createChat(projectId);

    const messages = Array.from({ length: 10 }, (_, idx) => ({
      role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Message ${idx}`,
      trace: [{ kind: 'step' as const, tool: 'recall', target: `item-${idx}`, evariste: true }],
      changes: [
        {
          path: `src/file${idx}.ts`,
          additions: 12,
          deletions: 3,
          status: 'modified' as const,
          patch: '@@ -1,3 +1,12 @@\n' + '+line\n'.repeat(500),
        },
      ],
    }));

    updateChat(projectId, { messages }, { chatId });
    flushSavedChats();

    const raw = localStorage.getItem(`evariste.chats.${projectId}`);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    const savedSession = parsed.sessions.find((s: { id: string }) => s.id === chatId);
    expect(savedSession).toBeDefined();

    // All patches must be stripped from persisted messages, while metadata stays intact.
    for (const msg of savedSession.state.messages) {
      if (msg.changes) {
        expect(msg.changes[0].path).toContain('src/file');
        expect(msg.changes[0].patch).toBeUndefined();
      }
    }

    // Only the last 6 messages retain traces in localStorage.
    const withTraces = savedSession.state.messages.filter((m: { trace?: unknown[] }) => m.trace);
    expect(withTraces.length).toBeLessThanOrEqual(6);
  });

  it('hydrates cross-device turns including cancelled status and deduplicates repeated turns', () => {
    const projectId = 'proj-hydrate';
    const turns: ChatTurnState[] = [
      {
        id: 'turn-done-1',
        chat_id: 'chat-remote-1',
        question: 'Explain the auth flow',
        status: 'done',
        trace: [{ kind: 'step', tool: 'recall', target: 'auth', evariste: true }],
        response: {
          reply: 'Local identity is resolved by tenancy.py.',
          mode: 'ask',
          branch: 'main',
          finish_reason: 'stop',
          tool_rounds_used: 1,
        },
        error: null,
        created_at: 1_700_000_000,
        updated_at: 1_700_000_010,
      },
      {
        id: 'turn-cancelled-2',
        chat_id: 'chat-remote-1',
        question: 'Refactor everything',
        status: 'cancelled',
        trace: [{ kind: 'text', text: 'Started scanning files...' }],
        response: null,
        error: null,
        created_at: 1_700_000_020,
        updated_at: 1_700_000_025,
      },
    ];

    hydrateProjectChatsFromTurns(projectId, turns);
    // Running hydrate a second time with the same payload must not duplicate messages.
    hydrateProjectChatsFromTurns(projectId, turns);

    const state = getChat(projectId, 'chat-remote-1');
    expect(state.messages).toHaveLength(4);
    expect(state.messages[0]).toMatchObject({
      role: 'user',
      content: 'Explain the auth flow',
      turn_id: 'turn-done-1',
    });
    expect(state.messages[1]).toMatchObject({
      role: 'assistant',
      content: 'Local identity is resolved by tenancy.py.',
      turn_id: 'turn-done-1',
    });
    expect(state.messages[3]).toMatchObject({
      role: 'assistant',
      content: 'Started scanning files...',
      turn_id: 'turn-cancelled-2',
      interrupted: true,
      finish_reason: 'cancelled',
    });
  });
});
