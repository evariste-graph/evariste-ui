/**
 * ``*`` — the catch-all 404 page. Rendered by the last ``<Route>``
 * in :file:`App.tsx`.
 *
 * We use a plain ``<a href>`` for the "Go to dashboard" link
 * (not ``<Link>``/``<NavLink>``) because this page can be reached
 * by hard-typing a URL — using an anchor forces a full-page
 * reload, which guarantees the SPA re-mounts cleanly even if some
 * provider higher up fell over.
 */
export function NotFoundPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-brand-ink text-brand-text text-center px-6">
      <p className="text-7xl font-bold bg-brand-gradient bg-clip-text text-transparent tracking-tight">
        404
      </p>
      <h1 className="mt-4 text-2xl font-semibold">This page is dust.</h1>
      <p className="mt-2 text-sm text-brand-mute max-w-md">
        The URL you landed on doesn't match any route in the SPA.
      </p>
      <a
        href="/app/dashboard"
        className="mt-6 inline-flex items-center justify-center h-10 px-5 rounded-lg bg-brand-gradient text-white font-medium shadow-glow-sm hover:shadow-glow transition-shadow"
      >
        Go to dashboard
      </a>
    </div>
  );
}
