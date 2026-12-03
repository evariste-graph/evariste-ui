/**
 * Pill — tiny inline chip. Linear-density: 11px font, 2px vertical
 * padding, no border by default.
 *
 * Variants map to brand semantic colours:
 *   neutral  grey — "unassigned"
 *   success  green — "active", "connected"
 *   warning  amber — "pending"
 *   danger   red — "revoked"
 *   accent   violet — informational
 */
import type { ReactNode } from 'react';

type Variant = 'neutral' | 'success' | 'warning' | 'danger' | 'accent';
type Dot = 'none' | 'solid' | 'pulse';

const _variants: Record<Variant, { bg: string; text: string; dot: string }> = {
  neutral: {
    bg: 'bg-brand-panel-raised',
    text: 'text-brand-mute',
    dot: 'bg-brand-mute',
  },
  success: {
    bg: 'bg-brand-success/10',
    text: 'text-brand-success',
    dot: 'bg-brand-success',
  },
  warning: {
    bg: 'bg-brand-warning/10',
    text: 'text-brand-warning',
    dot: 'bg-brand-warning',
  },
  danger: {
    bg: 'bg-brand-danger/10',
    text: 'text-brand-danger',
    dot: 'bg-brand-danger',
  },
  accent: {
    bg: 'bg-brand-accent/10',
    text: 'text-brand-violet',
    dot: 'bg-brand-accent',
  },
};

export function Pill({
  children,
  variant = 'neutral',
  dot = 'none',
  className = '',
}: {
  children: ReactNode;
  variant?: Variant;
  dot?: Dot;
  className?: string;
}) {
  const v = _variants[variant];
  return (
    <span
      className={[
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5',
        'text-[11px] font-medium leading-none',
        v.bg,
        v.text,
        className,
      ].join(' ')}
    >
      {dot !== 'none' && (
        <span
          className={[
            'w-1 h-1 rounded-full',
            v.dot,
            dot === 'pulse' && 'animate-pulse-dot',
          ]
            .filter(Boolean)
            .join(' ')}
        />
      )}
      {children}
    </span>
  );
}
