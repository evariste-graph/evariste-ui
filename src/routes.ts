/**
 * Route path constants — one source of truth for every URL the SPA
 * knows about.
 */
export const BASENAME = '/app';

export function routerPath(browserPath: string): string {
  if (browserPath === BASENAME) return '/';
  return browserPath.startsWith(`${BASENAME}/`) || browserPath.startsWith(`${BASENAME}?`)
    ? browserPath.slice(BASENAME.length) || '/'
    : browserPath;
}

export const ROUTES = {
  ROOT: '/',
  DASHBOARD: '/dashboard',
  PROJECTS: '/projects',
  PROJECT_DETAIL: '/projects/:id',
  INTEGRATIONS: '/account/integrations',
} as const;

export const LEGACY_ROUTES: ReadonlyArray<readonly [string, RoutePath]> = [
  ['/integrations', ROUTES.INTEGRATIONS],
];

export type RoutePath = typeof ROUTES[keyof typeof ROUTES];

export function projectPath(id: string): string {
  return `/projects/${id}`;
}
