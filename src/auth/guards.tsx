import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useMe } from '../lib/queries';
import { Spinner, ErrorState } from '../ui';

function FullPageSpinner() {
  return <div className="flex min-h-dvh items-center justify-center"><Spinner className="size-6" /></div>;
}

/** Requires a signed-in user who has finished onboarding. */
export function RequireAuth() {
  const { data: me, isLoading, error, refetch } = useMe();
  const loc = useLocation();
  if (isLoading) return <FullPageSpinner />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} className="min-h-dvh justify-center" />;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (me.needsOnboarding && loc.pathname !== '/onboarding') return <Navigate to="/onboarding" replace />;
  return <Outlet />;
}

export function RequireAdmin() {
  const { data: me } = useMe();
  if (!me?.isAdmin) return <Navigate to="/app" replace />;
  return <Outlet />;
}

/** Signed-in visitors skip the login page. */
export function RedirectIfAuthed() {
  const { data: me, isLoading } = useMe();
  if (isLoading) return <FullPageSpinner />;
  if (me) return <Navigate to={me.needsOnboarding ? '/onboarding' : '/app'} replace />;
  return <Outlet />;
}
