import { memo, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ComposerBox } from '@evariste/ui-core/features/chat/ChatComposer';
import { ChatTranscript } from '@evariste/ui-core/features/chat/ChatMessages';
import type { UIMessage } from '@evariste/ui-core/features/chat/turnHelpers';

const SAMPLE_MESSAGES: UIMessage[] = [
  { role: 'user', content: 'Show me the API contracts', turn_id: 't-1' },
  {
    role: 'assistant',
    content: 'Here are the **updated** routes.',
    turn_id: 't-1',
    changes: [
      {
        path: 'src/api/routers/projects/preview.py',
        additions: 14,
        deletions: 2,
        status: 'modified',
        patch: '@@ -1,2 +1,14 @@\n+def serve_live_proxy(): pass',
      },
    ],
  },
];

describe('ComposerBox and ChatTranscript isolation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('typing in ComposerBox never re-renders a memoized ChatTranscript sibling', async () => {
    const user = userEvent.setup();
    const transcriptRenders = vi.fn();
    const onSubmit = vi.fn(() => true);

    const TrackedTranscript = memo(function TrackedTranscript({
      messages,
    }: {
      messages: UIMessage[];
    }) {
      transcriptRenders();
      return (
        <ChatTranscript
          messages={messages}
          busy={false}
          live={[]}
          liveBase={null}
          stopping={false}
          onPickStarter={vi.fn()}
          onBuildPlan={vi.fn()}
          onContinueMsg={vi.fn()}
          onStop={vi.fn()}
        />
      );
    });

    function Harness() {
      const [messages] = useState<UIMessage[]>(SAMPLE_MESSAGES);
      return (
        <div>
          <TrackedTranscript messages={messages} />
          <ComposerBox
            projectId="proj-typing"
            chatId="chat-1"
            mode="agent"
            busy={false}
            hasQueue={false}
            uploading={0}
            stopping={false}
            onSubmit={onSubmit}
            onStop={vi.fn()}
            onPasteFiles={vi.fn()}
            controls={null}
          />
        </div>
      );
    }

    render(<Harness />);
    expect(transcriptRenders).toHaveBeenCalledTimes(1);

    const box = screen.getByRole('textbox');
    await user.type(box, 'Fast typing without lag');

    // Every keystroke stayed inside ComposerBox; TrackedTranscript rendered only once.
    expect(transcriptRenders).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();

    // Shift+Enter adds a newline without submitting.
    await user.keyboard('{Shift>}{Enter}{/Shift}second line');
    expect(onSubmit).not.toHaveBeenCalled();

    // Plain Enter submits the current text.
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('Fast typing without lag\nsecond line', false);
  });

  it('shows Stop button while busy and expands file diffs inside ChatTranscript', async () => {
    const user = userEvent.setup();
    const onStop = vi.fn();

    render(
      <div>
        <ChatTranscript
          messages={SAMPLE_MESSAGES}
          busy={true}
          live={[]}
          turnId="job-12345678"
          liveBase={null}
          stopping={false}
          onPickStarter={vi.fn()}
          onBuildPlan={vi.fn()}
          onContinueMsg={vi.fn()}
          onStop={onStop}
        />
        <ComposerBox
          projectId="proj-busy"
          chatId="chat-busy"
          mode="agent"
          busy={true}
          hasQueue={false}
          uploading={0}
          stopping={false}
          onSubmit={vi.fn(() => true)}
          onStop={onStop}
          onPasteFiles={vi.fn()}
          controls={null}
        />
      </div>,
    );

    const stopBtn = screen.getByRole('button', { name: 'Stop running job' });
    await user.click(stopBtn);
    expect(onStop).toHaveBeenCalledTimes(1);

    // Expand ChangesBlock and reveal patch text.
    await user.click(screen.getByRole('button', { name: /1 file changed/i }));
    const fileBtn = screen.getByRole('button', {
      name: /src\/api\/routers\/projects\/preview\.py/i,
    });
    await user.click(fileBtn);
    expect(screen.getByText(/def serve_live_proxy/)).toBeInTheDocument();
  });
});
