/**
 * Tailwind config — full design system for the Évariste dashboard.
 *
 * TypeScript syntax notes:
 *
 *   - ``satisfies Config`` (TS 4.9+) type-checks the value WITHOUT
 *     widening it, so autocompletion on ``colors.brand.violet`` is
 *     still a precise literal string rather than ``string``.
 *   - Everything is one top-level ``theme.extend`` object. Values
 *     here *augment* Tailwind's defaults; we rely on Tailwind's
 *     built-in slate / zinc / red / amber / emerald scales still
 *     being available.
 *
 * Design language in one sentence:
 *
 *   "The website's night — near-black surfaces that melt into the
 *    page, hairline borders, one violet accent, Inter, and mono
 *    fonts for identifiers."
 */
import type { Config } from 'tailwindcss';

export default {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    './packages/ui-core/src/**/*.{ts,tsx}',
  ],
  // We render the dark theme by default without a toggle for v1.
  // ``darkMode: 'class'`` means ``dark:`` variants activate when
  // the ``<html class="dark">`` is set — which we do once in
  // ``index.html``.
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        /*
         * Évariste brand palette.
         *
         *   ink        page background (near-black with blue tint)
         *   panel      card surface, one shade above ink
         *   border     hairline borders, subtle
         *   mute       de-emphasised text
         *   text       primary text (near-white)
         *   accent     primary interactive (indigo-500)
         *   violet     secondary accent for gradients
         *   glow       translucent purple used in box-shadows
         */
        brand: {
          ink: '#08090a',
          'ink-raised': '#0b0c0e',
          panel: '#0f1012',
          'panel-raised': '#16171a',
          border: '#1b1c1f',
          'border-strong': '#2a2b30',
          mute: '#8a8f98',
          text: '#f7f8f8',
          accent: '#8b7cff',
          violet: '#b8a6ff',
          navy: '#16171a',
          glow: 'rgba(139, 124, 255, 0.3)',
          success: '#34d399',
          warning: '#fbbf24',
          danger: '#f06a80',
          github: '#f0f6fc',
        },
      },
      fontFamily: {
        sans: [
          'Inter', 'system-ui', '-apple-system',
          'Segoe UI', 'Roboto', 'sans-serif',
        ],
        mono: [
          'JetBrains Mono', 'ui-monospace', 'SFMono-Regular',
          'Menlo', 'Consolas', 'monospace',
        ],
        display: [
          'Inter', 'system-ui', 'sans-serif',
        ],
      },
      // Gradients are declared as background-image utilities so a
      // single class name applies them. ``brand-gradient`` is used
      // for the sidebar wordmark + primary CTA accents.
      backgroundImage: {
        'brand-gradient':
          'linear-gradient(135deg, #b8a6ff 0%, #8b7cff 100%)',
        'brand-gradient-subtle':
          'linear-gradient(180deg, rgba(139,124,255,0.08) 0%, rgba(139,124,255,0.0) 100%)',
        'panel-gradient':
          'linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.00) 100%)',
      },
      boxShadow: {
        // "elev" shadows read on dark background without looking cheap.
        'elev-1':
          '0 1px 2px rgba(0,0,0,0.4), 0 1px 1px rgba(0,0,0,0.3)',
        'elev-2':
          '0 4px 12px rgba(0,0,0,0.5), 0 2px 4px rgba(0,0,0,0.4)',
        'elev-3':
          '0 12px 32px rgba(0,0,0,0.55), 0 4px 10px rgba(0,0,0,0.4)',
        glow:
          '0 0 0 1px rgba(139,124,255,0.3), 0 8px 24px rgba(139,124,255,0.35)',
        'glow-sm':
          '0 0 0 1px rgba(139,124,255,0.3), 0 4px 12px rgba(139,124,255,0.25)',
        // LaKuenta's card: a soft halo rather than a hard edge.
        card: 'none',
      },
      // Named keyframes + animations. ``shimmer`` powers the empty-
      // state illustrations and loading skeletons; ``pulse-dot`` is
      // used on the "online" status indicators.
      keyframes: {
        shimmer: {
          '0%':   { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        'pulse-dot': {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%':      { opacity: '0.6', transform: 'scale(1.3)' },
        },
        'fade-up': {
          '0%':   { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        shimmer: 'shimmer 2.4s linear infinite',
        'pulse-dot': 'pulse-dot 1.8s ease-in-out infinite',
        'fade-up':  'fade-up 240ms ease-out both',
      },
      // LaKuenta cards are 15–20px; buttons are full pills.
      borderRadius: {
        xl: '1rem',
        '2xl': '1.25rem',
      },
    },
  },
  plugins: [],
} satisfies Config;
