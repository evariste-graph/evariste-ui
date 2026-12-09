/**
 * Brand marks for the BYOK LLM providers, drawn inline so they need no
 * network request and inherit size from the caller.
 */
import { useId } from 'react';

import type { ChatProvider, LLMProvider } from '../api/types';

const PATHS: Record<ChatProvider, string> = {
  cursor: 'M11.925 24 22.35 18 11.925 12 1.5 18zM22.35 18V6L11.925 0v12zM11.925 0 1.5 6v12l10.425-6zM22.35 6 11.925 24V12zM22.35 6l-10.425 6L1.5 6z',
  openai:
    'M22.282 9.821a5.985 5.985 0 0 0-.516-4.911 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.182a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .511 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365 2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z',
  anthropic:
    'M17.304 3.541h-3.672l6.696 16.918H24zm-10.608 0L0 20.459h3.744l1.37-3.553h7.005l1.369 3.553h3.744L10.536 3.541zm-.371 10.223 2.291-5.946 2.292 5.946z',
  // Two routes joining into one arrow, drawn as a line (not OpenRouter's own mark).
  openrouter: 'M2 7h4c4 0 5 5 9 5h6M2 17h4c4 0 5-5 9-5M17 8l4 4-4 4',
  gemini:
    'M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81',
};

/** Tile background + border per brand, for the settings rows. */
export const PROVIDER_TILE: Record<LLMProvider, string> = {
  openai: 'bg-white/[0.06] border-white/15 text-white',
  anthropic: 'bg-[#d97757]/10 border-[#d97757]/35 text-[#d97757]',
  gemini: 'bg-[#4285f4]/10 border-[#4285f4]/30 text-[#4285f4]',
  openrouter: 'bg-[#6467f2]/10 border-[#6467f2]/30 text-[#8b8dff]',
};

export function ProviderLogo({
  provider,
  size = 16,
  className,
}: {
  provider: ChatProvider;
  size?: number;
  className?: string;
}) {
  // Gemini's mark is a blue-to-violet gradient. A gradient is referenced
  // by id, and ids must be unique on the page, so each instance gets one.
  const gradientId = useId();
  const fill = provider === 'gemini' ? `url(#${gradientId})` : 'currentColor';
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label={provider}
    >
      {provider === 'gemini' && (
        <defs>
          <linearGradient id={gradientId} x1="0" y1="24" x2="24" y2="0">
            <stop offset="0" stopColor="#4285f4" />
            <stop offset="0.6" stopColor="#9b72cb" />
            <stop offset="1" stopColor="#d96570" />
          </linearGradient>
        </defs>
      )}
      {provider === 'openrouter' ? (
        <path d={PATHS[provider]} fill="none" stroke="currentColor" strokeWidth={2.2}
              strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d={PATHS[provider]} fill={fill} />
      )}
    </svg>
  );
}
