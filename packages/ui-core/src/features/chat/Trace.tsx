/**
 * How a chat turn reached its answer, drawn compactly.
 *
 * The server streams three things: thinking, answer text and tool
 * steps. Consecutive steps fold into one line ("Edited 3 files, read
 * 5"); the calls into Évariste's graph stay visible as glowing chips,
 * because they are what makes the answer grounded. Thinking folds to
 * one line once the turn moves on. Answer text is revealed a few
 * characters per frame, so 160-character bursts from the socket read
 * as a smooth stream: each arrival paints on the next frame, and a
 * burst spreads over a few frames instead of landing in one jump.
 */
import { isValidElement, memo, useEffect, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Brain, ChevronRight, FilePen, FileSearch, Loader2, Search, Sparkles, Terminal, Wrench } from 'lucide-react';

/** One piece of a turn as it streamed in. */
export type TraceItem =
  | { kind: 'thinking' | 'text' | 'status'; text: string }
  | { kind: 'step'; tool: string; target: string; evariste?: boolean };

type Step = Extract<TraceItem, { kind: 'step' }>;
type Block =
  | { kind: 'thinking' | 'text' | 'status'; text: string }
  | { kind: 'steps'; steps: Step[] };

type Category = 'edit' | 'read' | 'search' | 'shell' | 'other';
const CATEGORY: Record<string, Category> = {
  edit_file: 'edit', write_file: 'edit', edit: 'edit', write: 'edit', delete: 'edit',
  read_file: 'read', read: 'read', list_dir: 'read', ls: 'read',
  search: 'search', grep: 'search', glob: 'search', semSearch: 'search',
  shell: 'shell',
};
const ICON = { edit: FilePen, read: FileSearch, search: Search, shell: Terminal, other: Wrench };

const categoryOf = (s: Step): Category => CATEGORY[s.tool] ?? 'other';
const fileName = (path: string) => path.split('/').pop() || path;

/** Consecutive steps become one block; thinking and text stay as they came.
 *  A status line only says what is happening now: once anything follows it,
 *  or the turn is over, it is gone. */
function blocks(items: TraceItem[], live: boolean): Block[] {
  const out: Block[] = [];
  items.forEach((item, i) => {
    if (item.kind === 'status' && !(live && i === items.length - 1)) return;
    const last = out[out.length - 1];
    if (item.kind === 'step') {
      if (last?.kind === 'steps') last.steps.push(item);
      else out.push({ kind: 'steps', steps: [item] });
    } else {
      out.push({ ...item });
    }
  });
  return out;
}

function Status({ text }: { text: string }) {
  return (
    <p className="ev-pop flex items-center gap-1.5 text-[12px] text-brand-mute">
      <Loader2 size={11} className="flex-shrink-0 animate-spin text-brand-violet" />
      <span className="ev-shimmer truncate">{text}</span>
    </p>
  );
}

/** "Edited 3 files, read 5, searched twice": distinct files per verb. */
function describeSteps(steps: Step[]): string {
  const count = (c: Category) => new Set(steps.filter((s) => categoryOf(s) === c).map((s) => s.target)).size;
  const n = (k: number, one: string, many: string) => (k === 1 ? one : many.replace('#', String(k)));
  const parts = [
    count('edit') && n(count('edit'), 'Edited 1 file', 'Edited # files'),
    count('read') && n(count('read'), 'read 1 file', 'read #'),
    count('search') && n(count('search'), 'searched once', 'searched # times'),
    count('shell') && n(count('shell'), 'ran 1 command', 'ran # commands'),
    count('other') && n(count('other'), '1 other step', '# other steps'),
  ].filter(Boolean) as string[];
  const text = parts.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Évariste calls in a turn, grouped by tool: ``inspect ×2 · trace``. */
export function evaristeUsage(items: TraceItem[]): { tool: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const i of items) if (i.kind === 'step' && i.evariste) counts.set(i.tool, (counts.get(i.tool) ?? 0) + 1);
  return [...counts].map(([tool, count]) => ({ tool, count })).sort((a, b) => b.count - a.count);
}

/**
 * ``target`` painted at frame rate while ``live``.
 *
 * The latest text lives in a ref, so a new chunk does not cancel the
 * frame that is about to paint. A short arrival (a token or two) shows
 * whole on the next frame. A burst spreads over a few frames, a third
 * of what is still hidden each time, so the line keeps moving instead
 * of pausing and then jumping. When the turn ends, the rest appears.
 */
export function useSmoothText(target: string, live: boolean): string {
  const goal = useRef(target);
  goal.current = target;
  // On a mid-answer reload ``target`` already holds the text streamed so far;
  // show it immediately and only animate new deltas arriving afterward.
  const [shown, setShown] = useState(() => (live && target.length <= 32 ? '' : target));
  useEffect(() => {
    if (!live) {
      setShown(goal.current);
      return;
    }
    let frame = 0;
    const tick = () => {
      // Returning the same string lets React skip the render.
      setShown((prev) => {
        const next = goal.current;
        if (!next.startsWith(prev)) return next.slice(0, Math.min(prev.length, next.length));
        const hidden = next.length - prev.length;
        if (hidden <= 0) return prev;
        const step = hidden <= 24 ? hidden : Math.max(8, Math.ceil(hidden / 3));
        return next.slice(0, prev.length + step);
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [live]);
  return shown;
}

export function EvaristeChip({ tool, target, count, live }: {
  tool: string; target?: string; count?: number; live?: boolean;
}) {
  return (
    <span
      title={target ? `Évariste ${tool}: ${target}` : `Évariste ${tool}`}
      className={[
        'inline-flex items-center gap-1 h-6 max-w-full px-2 rounded-full text-[11.5px]',
        'border border-brand-accent/40 bg-brand-accent/10 text-brand-violet',
        live ? 'ev-glow' : '',
      ].join(' ')}
    >
      <Sparkles size={11} className="flex-shrink-0" />
      <span className="font-medium">{tool}</span>
      {target && <span className="truncate text-brand-text/80 font-mono text-[10.5px]">{target}</span>}
      {count && count > 1 ? <span className="text-brand-mute">×{count}</span> : null}
    </span>
  );
}

function StepGroup({ steps, live }: { steps: Step[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const graph = steps.filter((s) => s.evariste);
  const work = steps.filter((s) => !s.evariste);
  const current = live ? steps[steps.length - 1] : null;
  return (
    <div className="space-y-1.5">
      {graph.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {graph.map((s, i) => (
            <EvaristeChip key={i} tool={s.tool} target={s.target} live={live && s === current} />
          ))}
        </div>
      )}
      {work.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="group inline-flex items-center gap-1.5 max-w-full text-[12px] text-brand-mute hover:text-brand-text"
          >
            <ChevronRight size={12} className={`flex-shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
            <span className="truncate">{describeSteps(work)}</span>
          </button>
          {current && !current.evariste && !open && (
            <p className="pl-[18px] mt-0.5 text-[11.5px] font-mono truncate ev-shimmer">
              {current.tool} {current.target}
            </p>
          )}
          <div className={`grid transition-[grid-template-rows] duration-200 ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
            <ul className="overflow-hidden pl-[18px] space-y-0.5">
              {work.map((s, i) => {
                const Icon = ICON[categoryOf(s)];
                return (
                  <li key={i} className="flex items-center gap-1.5 text-[11.5px] text-brand-mute min-w-0 pt-0.5">
                    <Icon size={11} className="flex-shrink-0 text-brand-violet/80" />
                    <span className="flex-shrink-0">{s.tool}</span>
                    <span className="font-mono truncate text-brand-text/80" title={s.target}>{fileName(s.target)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function Thinking({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  const shown = useSmoothText(text, live);
  if (live) {
    // The whole thought, newest at the bottom. A 96px clip hid everything
    // after the first few lines, so a long Composer think looked frozen.
    return (
      <div className="max-h-72 overflow-y-auto text-[12px] italic leading-relaxed text-brand-mute">
        <p className="whitespace-pre-wrap">{shown}</p>
      </div>
    );
  }
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-[12px] text-brand-mute hover:text-brand-text">
        <ChevronRight size={12} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
        <Brain size={11} /> Thought
      </button>
      {open && <p className="mt-1 pl-[18px] text-[12px] italic leading-relaxed text-brand-mute whitespace-pre-wrap">{text}</p>}
    </div>
  );
}

/** The characters inside a markdown node. A fence's child is a `<code>` element,
 *  so a string is returned as itself, an array is joined, and an element is
 *  read through its `children` prop. */
function nodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeText(node.props.children);
  return '';
}

/** A fenced block stays shut. The prose already said what the code does;
 *  opening it is a choice. Inline `code` never comes through here: markdown
 *  wraps only fences in `<pre>`. */
export function CodeFence({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  // The parser keeps a trailing newline, which would count as an extra line.
  const text = nodeText(children).replace(/\n$/, '');
  const lines = text ? text.split('\n').length : 0;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="my-1 inline-flex items-center gap-1.5 text-[12.5px] text-brand-mute hover:text-brand-text"
      >
        <ChevronRight size={12} />
        {lines} {lines === 1 ? 'line' : 'lines'} of code
      </button>
    );
  }
  return (
    <div className="my-2">
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="mb-1 inline-flex items-center gap-1.5 text-[12.5px] text-brand-mute hover:text-brand-text"
      >
        <ChevronRight size={12} className="rotate-90" />
        Hide code
      </button>
      <pre>{children}</pre>
    </div>
  );
}

export const chatMarkdown = { pre: CodeFence };

/** Markdown for the part of an answer that will not change this frame.
 *  ``memo`` skips the parse when ``text`` is the same string. */
const StableMarkdown = memo(function StableMarkdown({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={chatMarkdown}>{text}</ReactMarkdown>;
});

/** Completed paragraphs stay put. The open paragraph, or an unclosed
 *  code fence, is the only part parsed again as characters arrive.
 *  ``split('```')`` yields one more piece than there are fences, so an
 *  odd count means a fence is still open. */
function splitLive(text: string): { done: string; tail: string } {
  const fences = text.split('```').length - 1;
  if (fences % 2 === 1) {
    const at = text.lastIndexOf('```');
    return { done: text.slice(0, at), tail: text.slice(at) };
  }
  const at = text.lastIndexOf('\n\n');
  if (at <= 0) return { done: '', tail: text };
  return { done: text.slice(0, at), tail: text.slice(at) };
}

function Text({ text, live }: { text: string; live: boolean }) {
  const shown = useSmoothText(text, live);
  if (!live) {
    return (
      <div className="ev-markdown text-[13px] text-brand-text">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={chatMarkdown}>{shown}</ReactMarkdown>
      </div>
    );
  }
  const { done, tail } = splitLive(shown);
  return (
    <div className="ev-markdown text-[13px] text-brand-text ev-caret">
      {done ? <StableMarkdown text={done} /> : null}
      {tail ? <ReactMarkdown remarkPlugins={[remarkGfm]} components={chatMarkdown}>{tail}</ReactMarkdown> : null}
    </div>
  );
}

/** The trace of a turn; ``live`` while it is still streaming. */
export function TraceView({ items, live }: { items: TraceItem[]; live: boolean }) {
  const all = blocks(items, live);
  return (
    <div className="space-y-2">
      {all.map((b, i) => {
        const last = live && i === all.length - 1;
        if (b.kind === 'status') return <Status key={`status:${b.text}`} text={b.text} />;
        if (b.kind === 'steps') return <StepGroup key={i} steps={b.steps} live={last} />;
        if (b.kind === 'thinking') return <Thinking key={i} text={b.text} live={last} />;
        return <Text key={i} text={b.text} live={last} />;
      })}
    </div>
  );
}

/**
 * Keeps ``scroller`` pinned to the bottom while ``content`` grows, as
 * long as the reader is at the bottom. Scrolling up unpins it; coming
 * back down pins it again.
 */
export function useStickToBottom(
  scroller: React.RefObject<HTMLElement>,
  content: React.RefObject<HTMLElement>,
  /** False while the elements are not mounted (a collapsed pane). */
  mounted: boolean,
) {
  const pinned = useRef(true);
  useEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!mounted || !el || !inner) return;
    const onScroll = () => { pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };
    const follow = () => { if (pinned.current) el.scrollTop = el.scrollHeight; };
    el.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(follow);
    observer.observe(inner);
    return () => {
      el.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, [scroller, content, mounted]);
}
