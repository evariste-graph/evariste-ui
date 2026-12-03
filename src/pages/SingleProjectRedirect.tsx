/**
 * In Local Self-Hosted Mode (``IS_LOCAL_MODE``), Évariste runs as a
 * single-project workspace: opening ``/``, ``/dashboard``, or ``/projects``
 * resolves the one workspace project and navigates directly into its
 * ``ProjectDetailPage`` (``/projects/:id``).
 */
import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';

import { useApi } from '../api/client';
import { projectPath } from '../routes';

export function SingleProjectRedirect() {
  const api = useApi();
  const [projectId, setProjectId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listProjects()
      .then((rows) => {
        if (cancelled) return;
        if (rows.length > 0) {
          setProjectId(rows[0].id);
        } else {
          setError('No workspace project found.');
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  if (projectId) {
    return <Navigate to={projectPath(projectId)} replace />;
  }
  if (error) {
    return <p className="text-[13px] text-brand-danger">{error}</p>;
  }
  return <p className="text-[12px] text-brand-mute">Loading workspace…</p>;
}
