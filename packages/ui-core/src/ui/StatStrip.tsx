/**
 * StatStrip — a one-row dense inline-stats strip.
 *
 * Replaces the "grid of 4 stat cards" pattern used earlier. Each
 * stat is a tight ``label · value`` pair separated by vertical
 * dividers; the whole thing sits on the bare surface, no card
 * wrapper. ~24px tall.
 *
 * Example:
 *   <StatStrip stats={[
 *     { label: 'Projects', value: 3 },
 *     { label: 'Repos', value: 14 },
 *     { label: 'Endpoints', value: 61 },
 *   ]} />
 */
import type { ReactNode } from 'react';

export interface Stat {
  label: string;
  value: ReactNode;
  tone?: 'default' | 'warning' | 'success' | 'danger';
  onClick?: () => void;
  active?: boolean;
}

const _tones: Record<NonNullable<Stat['tone']>, string> = {
  default: 'text-brand-text',
  warning: 'text-brand-warning',
  success: 'text-brand-success',
  danger: 'text-brand-danger',
};

export function StatStrip({ stats }: { stats: Stat[] }) {
  return (
    <div className="flex items-center gap-x-6 gap-y-2 flex-wrap text-[13px]">
      {stats.map((s, i) => {
        const body = (
          <>
            <span className="text-brand-mute text-[11px] uppercase tracking-wider">
              {s.label}
            </span>
            <span
              className={[
                'font-semibold tabular-nums',
                _tones[s.tone ?? 'default'],
              ].join(' ')}
            >
              {s.value}
            </span>
          </>
        );
        return (
          <div key={s.label} className="flex items-baseline gap-2">
            {s.onClick ? (
              <button
                type="button"
                onClick={s.onClick}
                className={[
                  'flex items-baseline gap-2 rounded px-1 -mx-1',
                  s.active ? 'bg-brand-panel-raised' : 'hover:bg-brand-panel-raised/70',
                ].join(' ')}
              >
                {body}
              </button>
            ) : (
              body
            )}
            {i < stats.length - 1 && (
              <span className="w-px h-3 bg-brand-border ml-2" aria-hidden />
            )}
          </div>
        );
      })}
    </div>
  );
}
