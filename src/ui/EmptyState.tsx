/**
 * EmptyState — "nothing here yet" surface. Linear-flat: small icon,
 * tight title, inline action. No glow halo, no gradient wash.
 */
import type { ReactNode } from 'react';

export function EmptyState({
  icon,
  title,
  description,
  actions,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="surface flex flex-col items-center text-center py-10 px-6">
      {icon && (
        <div className="mb-3 flex items-center justify-center w-9 h-9 rounded-md bg-brand-panel-raised text-brand-mute">
          {icon}
        </div>
      )}
      <h3 className="text-[14px] font-semibold text-brand-text">{title}</h3>
      {description && (
        <p className="mt-1 text-[12px] text-brand-mute max-w-md">
          {description}
        </p>
      )}
      {actions && <div className="mt-4 flex items-center gap-1.5">{actions}</div>}
    </div>
  );
}
