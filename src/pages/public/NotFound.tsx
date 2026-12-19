import { PublicPage } from '../../layout/PublicLayout';
import { ButtonLink } from '../../ui';

export default function NotFound() {
  return (
    <PublicPage>
      <div className="py-20 text-center">
        <p className="font-display text-6xl font-semibold text-ink-300 tnum">404</p>
        <h1 className="mt-4 text-2xl font-semibold text-ink-900">Page not found</h1>
        <p className="mt-2 text-ink-500">The page you’re looking for doesn’t exist or has moved.</p>
        <ButtonLink to="/" className="mt-8">Go home</ButtonLink>
      </div>
    </PublicPage>
  );
}
