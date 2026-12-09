/** Top-level route map for Évariste UI (Single-Project Local Workspace). */
import { Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { CoreUiProvider, lazyWithReload } from '@evariste/ui-core';
import { AppShell } from './layout/AppShell';
import { SingleProjectRedirect } from './pages/SingleProjectRedirect';
import { ROUTES, projectPath } from './routes';

const IntegrationsPage = lazyWithReload(() =>
  import('./pages/Integrations').then((m) => ({ default: m?.IntegrationsPage })),
);
const NotFoundPage = lazyWithReload(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m?.NotFoundPage })),
);
const ProjectDetailPage = lazyWithReload(() =>
  import('./pages/ProjectDetail').then((m) => ({ default: m?.ProjectDetailPage })),
);

export default function App() {
  return (
    <CoreUiProvider
      isLocalMode={true}
      requiresAuth={false}
      routes={{
        integrations: ROUTES.INTEGRATIONS,
        billing: null,
        projectPath,
      }}
    >
      <Suspense fallback={<div className="p-6 text-[12px] text-brand-mute">Loading…</div>}>
        <Routes>
          <Route path={ROUTES.ROOT} element={<Navigate to={ROUTES.PROJECTS} replace />} />
          <Route element={<AppShell />}>
            <Route path={ROUTES.DASHBOARD} element={<SingleProjectRedirect />} />
            <Route path={ROUTES.PROJECTS} element={<SingleProjectRedirect />} />
            <Route path={ROUTES.PROJECT_DETAIL} element={<ProjectDetailPage />} />
            <Route path={ROUTES.INTEGRATIONS} element={<IntegrationsPage />} />
            <Route path="/integrations" element={<Navigate to={ROUTES.INTEGRATIONS} replace />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </CoreUiProvider>
  );
}
