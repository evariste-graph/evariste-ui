/**
 * Card — the LEGACY surface primitive, kept thin for pages that
 * actually need a bordered container (chat panel, graph canvas).
 *
 * Prefer:
 *   - ``<Table>``   for tabular data
 *   - ``<StatStrip>`` for inline stats
 *   - no wrapper   for most lists (plain rows on the ink background)
 *
 * Only reach for ``<Card>`` when you need a visually-grouped region
 * with its own padding and border — e.g. the chat panel + settings
 * sidebar on the project detail page.
 */
import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
  onClick?: () => void;
}

export function Card({
  children,
  className = '',
  style,
  onClick,
}: CardProps) {
  return (
    <div
      onClick={onClick}
      style={style}
      className={[
        'surface',
        onClick && 'cursor-pointer hover:border-brand-border-strong transition-colors',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </div>
  );
}
