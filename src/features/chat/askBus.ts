/**
 * Ask or open the chat from anywhere on a project page (Findings
 * "Investigate", ongoing background chat pills, etc.).
 *
 * A ``CustomEvent`` on ``window`` carries the request, so the calling
 * screen needs no direct reference to ``<ChatPane />``.
 */
import type { ChatMode } from '../../api/types';

export type ChatAsk = {
  projectId: string;
  text: string;
  mode: ChatMode;
  /** Target conversation id (when already created by the caller). */
  chatId?: string;
  /** Start a fresh conversation instead of appending to the current one. */
  newChat?: boolean;
  /** Suggested branch (e.g. ``evariste/investigate-findings``) to isolate the work. */
  branchName?: string;
};

export type ChatOpen = {
  projectId: string;
  chatId: string;
};

const ASK_EVENT = 'ev:chat-ask';
const OPEN_EVENT = 'ev:chat-open';

export function askInChat(ask: ChatAsk): void {
  window.dispatchEvent(new CustomEvent<ChatAsk>(ASK_EVENT, { detail: ask }));
}

/** Calls ``handle`` for each ask; returns the unsubscribe. */
export function onChatAsk(handle: (ask: ChatAsk) => void): () => void {
  const listener = (e: Event) => handle((e as CustomEvent<ChatAsk>).detail);
  window.addEventListener(ASK_EVENT, listener);
  return () => window.removeEventListener(ASK_EVENT, listener);
}

/** Expand the chat pane and switch to ``chatId``. */
export function openChatInPane(open: ChatOpen): void {
  window.dispatchEvent(new CustomEvent<ChatOpen>(OPEN_EVENT, { detail: open }));
}

export function onChatOpen(handle: (open: ChatOpen) => void): () => void {
  const listener = (e: Event) => handle((e as CustomEvent<ChatOpen>).detail);
  window.addEventListener(OPEN_EVENT, listener);
  return () => window.removeEventListener(OPEN_EVENT, listener);
}
