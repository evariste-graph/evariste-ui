/**
 * Button primitive — LaKuenta pill shape (``rounded-full``), flat
 * fill, glow only on the primary CTA.
 *
 * Variants
 *   primary    violet solid, used for the main CTA on each page
 *   secondary  ghost-filled panel row — the default
 *   ghost      no fill, no border — for inline actions
 *   danger     red — destructive confirmations only
 *
 * Sizes
 *   sm  h-7   icon-row density
 *   md  h-8   default
 *   lg  h-9   hero CTA on a mostly-empty page
 *
 * React/TS notes:
 *   - ``Record<Variant, string>`` gives us a typed lookup table so
 *     a typo in a variant name breaks compile.
 *   - ``React.ComponentProps<'button'>`` means every native button
 *     prop (``onClick``, ``aria-*``, ``type``, ``disabled``) works
 *     without being re-declared here.
 */
import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const _variants: Record<Variant, string> = {
  primary:
    'bg-brand-accent text-white border border-brand-accent shadow-glow-sm ' +
    'hover:bg-brand-accent/90 hover:border-brand-accent/90 ' +
    'disabled:bg-brand-border disabled:border-brand-border ' +
    'disabled:text-brand-mute',
  secondary:
    'bg-brand-panel border border-brand-border text-brand-text ' +
    'hover:bg-brand-panel-raised hover:border-brand-border-strong ' +
    'disabled:text-brand-mute',
  ghost:
    'text-brand-mute hover:text-brand-text hover:bg-brand-panel-raised ' +
    'disabled:text-brand-border-strong',
  danger:
    'bg-brand-danger/90 text-white border border-brand-danger/90 ' +
    'hover:bg-brand-danger hover:border-brand-danger ' +
    'disabled:bg-brand-danger/30 disabled:border-brand-danger/30',
};

const _sizes: Record<Size, string> = {
  sm: 'h-7 px-3 text-[12px] gap-1.5',
  md: 'h-8 px-4 text-[13px] gap-1.5',
  lg: 'h-10 px-5 text-[14px] gap-2',
};

interface ButtonProps
  extends Omit<React.ComponentProps<'button'>, 'children' | 'className'> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  children?: ReactNode;
  className?: string;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  children,
  className,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={[
        'inline-flex items-center justify-center',
        'rounded-full font-medium whitespace-nowrap',
        'transition-[color,background-color,border-color,transform] duration-100',
        'enabled:active:scale-[0.96]',
        'focus-visible:outline focus-visible:outline-1 focus-visible:outline-brand-accent',
        'disabled:cursor-not-allowed',
        _variants[variant],
        _sizes[size],
        className ?? '',
      ].join(' ')}
    >
      {loading ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : (
        icon
      )}
      {children}
    </button>
  );
}
