/**
 * Évariste monogram: an "É" set in a violet tile. Stands in
 * for the agent wherever a chat UI would put an avatar.
 */
export function EvMark({ size = 20, live = false }: { size?: number; live?: boolean }) {
  return (
    <span
      className={[
        'relative inline-flex flex-shrink-0 items-center justify-center rounded-md',
        'bg-gradient-to-br from-brand-violet to-brand-accent text-white font-semibold',
        live ? 'shadow-[0_0_0_3px_rgba(139,124,255,0.25)]' : '',
      ].join(' ')}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.55), lineHeight: 1 }}
      aria-hidden
    >
      É
      {live && (
        <span className="absolute -right-0.5 -top-0.5 w-1.5 h-1.5 rounded-full bg-brand-success animate-pulse" />
      )}
    </span>
  );
}
