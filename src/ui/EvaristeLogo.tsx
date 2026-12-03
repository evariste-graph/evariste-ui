/**
 * The Évariste mark: a script "E", the same one the website uses.
 * Takes the current text colour, so the parent decides its tone.
 */
export function EvaristeLogo({ size = 22, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-24 -8 112 88"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      overflow="visible"
      className={className}
      aria-label="Évariste"
    >
      <text
        x="32"
        y="56"
        textAnchor="middle"
        fontFamily="'Great Vibes', 'Snell Roundhand', 'Apple Chancery', cursive"
        fontSize="72"
        fill="currentColor"
      >
        E
      </text>
    </svg>
  );
}
