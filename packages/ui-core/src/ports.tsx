/**
 * Host-application injection boundary for ``@evariste/ui-core``.
 *
 * Keeps all shared UI components 100% independent of Clerk, Sentry, billing,
 * or multi-tenant SaaS pages. Both ``evariste-oss/evariste-ui`` (local mode)
 * and ``evariste-frontend`` (hosted SaaS) wrap their root app in
 * ``<CoreUiProvider>`` to supply auth tokens, route helpers, and optional
 * SaaS slots.
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type {
  BillingStatus,
  CursorModel,
  FlyDeployResult,
  ProjectAccess,
} from './api/types';

export type RepoPickerSlotProps = {
  projectId: string;
  projectName?: string;
  autoFocus?: boolean;
  onLoaded?: () => void;
};

export type CoreHostRoutes = {
  integrations: string;
  billing: string | null;
  projectPath: (projectId: string) => string;
};

export type CoreSaasExtensions = {
  deployToFly?: (projectId: string, repo?: string) => Promise<FlyDeployResult>;
  getProjectAccess?: (projectId: string) => Promise<ProjectAccess>;
  getBillingStatus?: () => Promise<BillingStatus>;
  listCursorModels?: () => Promise<CursorModel[]>;
};

export type CoreHostConfig = {
  /** True for local single-workspace OSS mode; false for hosted SaaS. */
  isLocalMode: boolean;
  /** True when WebSocket / SSE streams require a Bearer ``?token=`` query param. */
  requiresAuth: boolean;
  /** Async getter for the current user's Bearer JWT (returns ``null`` in local mode). */
  getToken: () => Promise<string | null>;
  /** Route targets used by shared links (Integrations, optional Billing, Project detail). */
  routes: CoreHostRoutes;
  /** Optional SaaS repo-picker widget rendered inside ``GitPanel`` when adding repos. */
  renderRepoPicker?: (props: RepoPickerSlotProps) => ReactNode;
  /** Optional SaaS-only API helpers consumed by shared panels when running hosted. */
  extensions?: CoreSaasExtensions;
};

const DEFAULT_GET_TOKEN = async (): Promise<string | null> => null;

const DEFAULT_HOST: CoreHostConfig = {
  isLocalMode: true,
  requiresAuth: false,
  getToken: DEFAULT_GET_TOKEN,
  routes: {
    integrations: '/account/integrations',
    billing: null,
    projectPath: (id: string) => `/projects/${id}`,
  },
};

const CoreHostContext = createContext<CoreHostConfig>(DEFAULT_HOST);

export type CoreUiProviderProps = Partial<CoreHostConfig> & {
  children: ReactNode;
};

export function CoreUiProvider({
  isLocalMode = DEFAULT_HOST.isLocalMode,
  requiresAuth = DEFAULT_HOST.requiresAuth,
  getToken = DEFAULT_GET_TOKEN,
  routes,
  renderRepoPicker,
  extensions,
  children,
}: CoreUiProviderProps) {
  const mergedRoutes = useMemo<CoreHostRoutes>(
    () => ({
      integrations: routes?.integrations ?? DEFAULT_HOST.routes.integrations,
      billing: routes?.billing !== undefined ? routes.billing : DEFAULT_HOST.routes.billing,
      projectPath: routes?.projectPath ?? DEFAULT_HOST.routes.projectPath,
    }),
    [routes?.integrations, routes?.billing, routes?.projectPath],
  );

  const value = useMemo<CoreHostConfig>(
    () => ({
      isLocalMode,
      requiresAuth,
      getToken,
      routes: mergedRoutes,
      renderRepoPicker,
      extensions,
    }),
    [isLocalMode, requiresAuth, getToken, mergedRoutes, renderRepoPicker, extensions],
  );

  return (
    <CoreHostContext.Provider value={value}>
      {children}
    </CoreHostContext.Provider>
  );
}

export function useCoreHost(): CoreHostConfig {
  return useContext(CoreHostContext);
}
