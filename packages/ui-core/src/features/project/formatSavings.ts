/**
 * Display helpers for the savings the graph logged on a project.
 *
 * ``formatTokens(1200)`` is ``"1.2k"``. The template string
 * `` `${...}` `` interpolates the number into the text.
 * ``toFixed`` returns a string with that many digits after the
 * dot, so 1200 becomes ``"1.2"`` and then we append ``k``.
 *
 * ``formatSavedTime`` turns seconds into ``45s``, ``7m``, or
 * ``2.0h``. ``Math.round`` is the nearest integer.
 */

export function formatTokens(n: number): string {
  if (n >= 1_000_000) {
    const digits = n >= 10_000_000 ? 0 : 1;
    return `${(n / 1_000_000).toFixed(digits)}m`;
  }
  if (n >= 1000) {
    const digits = n >= 10000 ? 0 : 1;
    return `${(n / 1000).toFixed(digits)}k`;
  }
  return String(n);
}

export function formatSavedTime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${(seconds / 3600).toFixed(1)}h`;
}

/** ``$0.42``; below a cent, ``<$0.01`` so a non-zero cost never reads as free. */
export function formatUsd(n: number): string {
  if (n > 0 && n < 0.01) return '<$0.01';
  return `$${n.toFixed(2)}`;
}

/** Round up to 1, 2 or 5 × 10ⁿ so the gridlines land on readable values. */
export function niceCeil(n: number): number {
  if (n <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(n));
  const step = [1, 2, 5, 10].find((m) => m * pow >= n) ?? 10;
  return step * pow;
}

/** A UTC day bucket (epoch seconds) as ``Oct 15``. */
export function dayLabel(day: number): string {
  return new Date(day * 1000).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}
