/**
 * The composer's pill picker: a rounded pill that opens a menu upward,
 * since the composer sits at the bottom of the screen. Mode, model and
 * reasoning all use it, so the three read as one row of controls.
 *
 * Options can be grouped under a small header (models by provider).
 * Escape or a click outside closes the menu.
 */
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export type PillOption<T extends string> = {
  value: T;
  label: string;
  hint?: string;
  icon?: ReactNode;
  disabled?: boolean;
};

export type PillGroup<T extends string> = {
  label?: string;
  /** Right of the header, e.g. "your key" or "not connected". */
  note?: string;
  options: readonly PillOption<T>[];
};

export function PillMenu<T extends string>({
  value, groups, onChange, icon, label, title, disabled, width = 240, footer,
}: {
  value: T;
  groups: readonly PillGroup<T>[];
  onChange: (value: T) => void;
  /** Shown in the pill before ``label``. */
  icon?: ReactNode;
  label: string;
  title?: string;
  disabled?: boolean;
  width?: number;
  /** Under the options, e.g. a link to connect a key. */
  footer?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      const outside = e instanceof MouseEvent && root.current && !root.current.contains(e.target as Node);
      if (outside || (e instanceof KeyboardEvent && e.key === 'Escape')) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div ref={root} className="relative flex-shrink-0 min-w-0">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="h-6 max-w-[180px] inline-flex items-center gap-1 rounded-full px-2 text-[11px] bg-white/[0.05] text-brand-text hover:bg-white/[0.09] disabled:opacity-50"
      >
        {icon && <span className="flex-shrink-0 text-brand-violet">{icon}</span>}
        <span className="truncate">{label}</span>
        <ChevronDown size={10} className={`flex-shrink-0 text-brand-mute transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          className="absolute bottom-full left-0 z-30 mb-1 rounded-lg border border-brand-border bg-brand-panel-raised p-1 shadow-elev-2"
          style={{ width }}
        >
          <ul role="listbox" className="max-h-80 overflow-y-auto">
            {groups.map((group, gi) => (
              <li key={group.label ?? gi} role="presentation">
                {group.label && (
                  <div className={`flex items-center justify-between px-2.5 pb-1 text-[10px] uppercase tracking-wider text-brand-mute ${gi > 0 ? 'pt-2 mt-1 border-t border-brand-border' : 'pt-1'}`}>
                    <span>{group.label}</span>
                    {group.note && <span className="normal-case tracking-normal">{group.note}</span>}
                  </div>
                )}
                <ul role="group">
                  {group.options.map((o) => (
                    <li
                      key={o.value}
                      role="option"
                      aria-selected={o.value === value}
                      aria-disabled={o.disabled}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        if (o.disabled) return;
                        onChange(o.value);
                        setOpen(false);
                      }}
                      className={[
                        'flex items-center gap-2 rounded-md px-2.5 py-1.5',
                        o.disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:bg-brand-accent/15',
                      ].join(' ')}
                    >
                      {o.icon && <span className="flex-shrink-0 text-brand-violet">{o.icon}</span>}
                      <span className="flex-1 min-w-0">
                        <span className="block truncate text-[12px] text-brand-text">{o.label}</span>
                        {o.hint && <span className="block truncate text-[10px] text-brand-mute">{o.hint}</span>}
                      </span>
                      {o.value === value && <Check size={13} className="text-brand-violet flex-shrink-0" />}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {footer && <div className="mt-1 pt-1 border-t border-brand-border">{footer}</div>}
        </div>
      )}
    </div>
  );
}
