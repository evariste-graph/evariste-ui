/**
 * Architecture boundary & zero-duplication guard for ``@evariste/ui-core``.
 *
 * Mirrors ``tests/test_layers.py`` on the Python side:
 *  1. ``packages/ui-core/src`` must stay 100% pure — zero Clerk, Sentry,
 *     or SaaS-only imports.
 *  2. The app's ``src/`` must not duplicate any component owned by
 *     ``@evariste/ui-core`` (changes propagate automatically from the
 *     single shared package).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const APP_SRC = path.resolve(__dirname, '../..');
const CORE_SRC = path.resolve(__dirname, '../../../packages/ui-core/src');

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (/\.tsx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('@evariste/ui-core boundary', () => {
  it('contains zero Clerk, Sentry, or host-app imports inside packages/ui-core', () => {
    const forbidden = [
      /from\s+['"]@clerk\//,
      /from\s+['"]@sentry\//,
      /from\s+['"][./]*auth\//,
      /from\s+['"][./]*env['"]/,
      /from\s+['"][./]*routes['"]/,
    ];
    const violations: string[] = [];
    for (const file of walkTsFiles(CORE_SRC)) {
      const text = fs.readFileSync(file, 'utf8');
      const rel = path.relative(CORE_SRC, file);
      for (const rx of forbidden) {
        if (rx.test(text)) {
          violations.push(`${rel} matches ${rx}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('has zero duplicated core UI files inside src/', () => {
    const allowedShims = new Set(['deployReload.ts']);
    const duplicates: string[] = [];
    for (const file of walkTsFiles(CORE_SRC)) {
      const rel = path.relative(CORE_SRC, file).replace(/\\/g, '/');
      if (rel === 'index.ts' || rel === 'ports.tsx' || allowedShims.has(rel)) {
        continue;
      }
      if (fs.existsSync(path.join(APP_SRC, rel))) {
        duplicates.push(rel);
      }
    }
    expect(duplicates).toEqual([]);
  });
});
