/**
 * Pure turn & message helpers shared by ``ChatPane`` and ``ChatMessages``.
 */
import type { AskResponse, ChatMode, ChatTurnState } from '../../api/types';
import type { StoredMessage } from './chatStore';
import type { TraceItem } from './Trace';

export type FileChange = {
  path: string;
  additions: number;
  deletions: number;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  patch?: string;
};

/** A chat message; lives in the per-project store so it survives navigation. */
export type UIMessage = StoredMessage;

/** The assistant message of a finished turn. The final answer replaces the
 *  streamed text; what came before it (thinking, steps, narration) is the trace. */
export function answerOf(
  resp: AskResponse,
  streamed: TraceItem[],
  pid: string,
  mode: ChatMode,
  turnId?: string,
): UIMessage {
  const kept = streamed.filter((item) => item.kind !== 'status');
  return {
    role: 'assistant',
    content: resp.reply,
    project_id: pid,
    trace: kept.filter((item, i, all) => !(i === all.length - 1 && item.kind === 'text')),
    changes: resp.changes,
    tokens_saved: resp.tokens_saved,
    seconds_saved: resp.seconds_saved,
    revisions: resp.revisions,
    preview_url: resp.preview_url,
    mode: resp.mode ?? mode,
    stashed: resp.stashed,
    routing: resp.routing,
    checks: resp.checks,
    turn_id: turnId,
    finish_reason: resp.finish_reason,
    interrupted: resp.finish_reason === 'max_tool_rounds',
  };
}

/** Preserve whatever a turn had already streamed when it stopped mid-answer,
 *  so reloading or stopping mid-answer keeps the partial text and trace on
 *  screen and lets the user click Keep going. */
export function partialAnswerOf(
  streamed: TraceItem[],
  pid: string,
  mode: ChatMode,
  turnId: string,
  finishReason?: string,
): UIMessage | null {
  const kept = streamed.filter((item) => item.kind !== 'status');
  const last = kept[kept.length - 1];
  const content = last?.kind === 'text' ? last.text : '';
  const trace = last?.kind === 'text' ? kept.slice(0, -1) : kept;
  if (!content && trace.length === 0 && finishReason !== 'cancelled') return null;
  return {
    role: 'assistant',
    content,
    project_id: pid,
    trace: trace.length > 0 ? trace : undefined,
    mode,
    turn_id: turnId,
    interrupted: true,
    ...(finishReason ? { finish_reason: finishReason } : {}),
  };
}

/** The server's saved trace in the chat's own item shape. */
export function traceOf(turn: ChatTurnState): TraceItem[] {
  return (turn.trace ?? []).map((i): TraceItem => (i.kind === 'step'
    ? { kind: 'step', tool: i.tool ?? '', target: i.target ?? '', evariste: i.evariste }
    : { kind: i.kind, text: i.text ?? '' }));
}

export const textSize = (items: TraceItem[]) =>
  items.reduce((n, i) => n + ('text' in i ? i.text.length : 1), 0);

export function newTurnId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `turn-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Chat used to stamp ``/user/projects/.../live/``, which 401s in a new tab. */
export function permanentLiveHref(url: string, liveBase: string | null): string {
  if (url.startsWith('/p/')) return url;
  if (liveBase && /\/user\/projects\/[^/]+\/live\/?/.test(url)) return liveBase;
  return url;
}
