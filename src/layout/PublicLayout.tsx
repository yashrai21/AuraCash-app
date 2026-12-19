import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Logo } from '../ui/Logo';
import { ThemeToggle } from '../ui/ThemeToggle';
import { buttonClass } from '../ui';
import { useMe } from '../lib/queries';

export function PublicHeader({ dark }: { dark?: boolean }) {
  const { data: me } = useMe();
  return (
    <header data-theme={dark ? 'dark' : undefined} className={clsx('relative z-20', dark ? 'text-white' : '')}>
      <div className="mx-auto flex h-18 max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
        <Logo tone={dark ? 'light' : 'dark'} />
        <nav className="flex items-center gap-1 sm:gap-2">
          <ThemeToggle />
          <a href="/#how-it-works" className={clsx('hidden rounded-lg px-3 py-2 text-sm font-medium sm:block', dark ? 'text-ink-600 hover:text-white' : 'text-ink-600 hover:text-ink-900')}>How it works</a>
          <Link to="/disclosures" className={clsx('hidden rounded-lg px-3 py-2 text-sm font-medium sm:block', dark ? 'text-ink-600 hover:text-white' : 'text-ink-600 hover:text-ink-900')}>Risk & disclosures</Link>
          {me ? (
            <Link to="/app" className={buttonClass(dark ? 'secondary' : 'primary', 'sm', 'ml-2')}>Open dashboard</Link>
          ) : (
            <>
              <Link to="/login" className={clsx('rounded-lg px-3 py-2 text-sm font-medium', dark ? 'text-ink-700 hover:text-white' : 'text-ink-700 hover:text-ink-900')}>Sign in</Link>
              <Link to="/login" className={buttonClass(dark ? 'secondary' : 'primary', 'sm', 'ml-1')}>Get started</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="border-t border-ink-200 bg-surface">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 sm:grid-cols-[1.4fr_1fr_1fr] sm:px-8">
        <div>
          <Logo />
          <p className="mt-3 max-w-sm text-sm text-ink-500">
            A marketplace connecting verified borrowers with verified lenders. AuraCash does not hold customer funds; transfers happen directly between members’ bank accounts.
          </p>
        </div>
        <div className="text-sm">
          <p className="font-semibold text-ink-900">Product</p>
          <ul className="mt-3 space-y-2 text-ink-500">
            <li><a href="/#how-it-works" className="hover:text-ink-900">How it works</a></li>
            <li><Link to="/login" className="hover:text-ink-900">Borrow</Link></li>
            <li><Link to="/login" className="hover:text-ink-900">Lend</Link></li>
          </ul>
        </div>
        <div className="text-sm">
          <p className="font-semibold text-ink-900">Company</p>
          <ul className="mt-3 space-y-2 text-ink-500">
            <li><Link to="/disclosures" className="hover:text-ink-900">Risk & disclosures</Link></li>
            <li><Link to="/help" className="hover:text-ink-900">Help & support</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-ink-100">
        <p className="mx-auto max-w-6xl px-5 py-5 text-xs text-ink-400 sm:px-8">© {new Date().getFullYear()} AuraCash. Lending involves risk of loss. Read the risk disclosures before lending.</p>
      </div>
    </footer>
  );
}

export function PublicPage({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-ink-50">
      <PublicHeader />
      <main className="mx-auto max-w-3xl px-5 pb-20 pt-8 sm:px-8">{children}</main>
      <PublicFooter />
    </div>
  );
}
