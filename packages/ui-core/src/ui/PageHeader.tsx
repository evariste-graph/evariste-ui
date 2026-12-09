/**
 * PageHeader — small, inline, no gradient bar.
 *
 * Linear-style: 17px bold title, 12px mute subtitle on the same
 * block, actions right-aligned. No illustrations, no accent bars,
 * no gradient tiles. The whole header is ~56px tall.
 */
import type { ReactNode } from 'react';

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-6 pb-5 mb-5 border-b border-brand-border">
      <div className="min-w-0">
        <h1 className="page-title truncate">{title}</h1>
        {subtitle && <p className="page-subtitle mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-1.5 flex-shrink-0">{actions}</div>}
    </header>
  );
}
