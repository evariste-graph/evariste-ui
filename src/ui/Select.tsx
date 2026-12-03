/**
 * Select primitive — a pill button that opens a styled list.
 *
 * The native ``<select>`` popup is drawn by the OS and ignores the
 * dark theme. This one is a ``button`` + ``role="listbox"`` panel:
 * click or Enter opens it, Escape or a click outside closes it,
 * arrow keys move the highlight.
 *
 * React/TS notes:
 *   - ``Option<V extends string>`` is a generic: the caller's value
 *     type (e.g. a union of ids) flows into ``onChange``.
 *   - ``useRef`` holds the DOM node so the outside-click listener
 *     can ask ``root.contains(target)``.
 */
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export type Option<V extends string> = {
  value: V;
  label: string;
  hint?: string;
  icon?: ReactNode;
};

export function Select<V extends string>({
  value,
  options,
  onChange,
  placeholder = 'Choose…',
  className,
  invalid = false,
}: {
  value: V | '';
  options: Option<V>[];
  onChange: (value: V) => void;
  placeholder?: string;
  className?: string;
  /** Red outline: the caller needs a value here before it can go on. */
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  function pick(option: Option<V>) {
    onChange(option.value);
    setOpen(false);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { setOpen(false); return; }
    if (!open && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown')) {
      e.preventDefault();
      setCursor(Math.max(0, options.findIndex((o) => o.value === value)));
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(options.length - 1, c + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
    if (e.key === 'Enter' && options[cursor]) { e.preventDefault(); pick(options[cursor]); }
  }

  return (
    <div ref={root} className={`relative ${className ?? ''}`} onKeyDown={onKey}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={[
          'h-7 w-full inline-flex items-center gap-2 rounded-full px-3',
          'bg-brand-panel border text-[12px] transition-colors',
          open
            ? 'border-brand-accent'
            : invalid
              ? 'border-brand-danger ring-2 ring-brand-danger/30'
              : 'border-brand-border hover:border-brand-border-strong',
        ].join(' ')}
      >
        {current?.icon}
        <span className={`truncate flex-1 text-left ${current ? 'text-brand-text' : 'text-brand-mute'}`}>
          {current?.label ?? placeholder}
        </span>
        <ChevronDown size={13} className={`text-brand-mute transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute right-0 z-30 mt-1 min-w-full w-max max-w-[22rem] max-h-72 overflow-auto rounded-lg border border-brand-border bg-brand-panel-raised p-1 shadow-elev-2"
        >
          {options.length === 0 && (
            <li className="px-2.5 py-1.5 text-[12px] text-brand-mute italic">Nothing to pick</li>
          )}
          {options.map((o, i) => {
            const selected = o.value === value;
            return (
              <li
                key={o.value}
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setCursor(i)}
                onMouseDown={(e) => { e.preventDefault(); pick(o); }}
                className={[
                  'flex items-center gap-2 rounded-md px-2.5 py-1.5 cursor-pointer text-[12px]',
                  i === cursor ? 'bg-brand-accent/15 text-brand-text' : 'text-brand-text',
                ].join(' ')}
              >
                {o.icon}
                <span className="flex-1 min-w-0">
                  <span className="block truncate">{o.label}</span>
                  {o.hint && <span className="block truncate text-[10px] text-brand-mute">{o.hint}</span>}
                </span>
                {selected && <Check size={13} className="text-brand-violet flex-shrink-0" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
