/**
 * Environment configuration for Évariste UI (local single-project mode).
 */

interface EvaristeEnv {
  VITE_LOCAL_MODE?: string;
  VITE_API_BASE?: string;
}

declare global {
  interface ImportMetaEnv extends Partial<EvaristeEnv> {}
}

/** Always true in the open-source single-project local workspace build. */
export const IS_LOCAL_MODE = true;

/** API origin or empty string for same-origin. */
export const API_BASE = import.meta.env.VITE_API_BASE ?? '';
