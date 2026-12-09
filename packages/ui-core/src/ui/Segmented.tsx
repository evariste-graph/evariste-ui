/**
 * A row of pill buttons, one selected. ``T`` is the option value type,
 * so ``onChange`` hands back the same type the caller passed in.
 */
export function Segmented<T extends string | number>({ value, options, onChange }: {
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded-lg border border-brand-border bg-white/[0.02] p-0.5">
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          onClick={() => onChange(v)}
          className={[
            'px-2.5 h-6 rounded-md text-[11px] transition-colors',
            v === value ? 'bg-white/[0.08] text-brand-text' : 'text-brand-mute hover:text-brand-text',
          ].join(' ')}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
