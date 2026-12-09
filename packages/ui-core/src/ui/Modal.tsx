/**
 * Modal primitive: a centred panel over a dimmed page.
 *
 * Escape or a click on the backdrop closes it. ``createPortal`` mounts
 * it on ``document.body`` so a parent's ``overflow`` or ``sticky``
 * cannot clip it.
 */
import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function Modal({
  title,
  subtitle,
  onClose,
  footer,
  children,
  width = 440,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-h-[80vh] flex flex-col rounded-xl border border-brand-border bg-brand-panel shadow-2xl"
        style={{ maxWidth: width }}
      >
        <div className="flex items-start gap-3 px-4 pt-3.5 pb-3 border-b border-brand-border">
          <div className="flex-1 min-w-0">
            <h2 className="text-[13px] font-medium text-brand-text">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[11px] text-brand-mute">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-6 h-6 rounded flex items-center justify-center text-brand-mute hover:text-brand-text hover:bg-white/[0.06]"
          >
            <X size={13} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-brand-border">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
