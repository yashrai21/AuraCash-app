import { useId } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';

export function LogoMark({ className }: { className?: string }) {
  // Unique per instance: a gradient defined inside a hidden (display:none) copy would not paint for the others.
  const gid = `ac-g-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 32 32" className={clsx('shrink-0', className ?? 'size-8')} aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${gid})`} />
      <path d="M9.5 22.5 16 8.5l6.5 14" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11.8 17.6h8.4" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ to = '/', tone = 'dark', className }: { to?: string; tone?: 'dark' | 'light'; className?: string }) {
  return (
    <Link to={to} className={clsx('inline-flex items-center gap-2.5 rounded-lg', className)} aria-label="AuraCash home">
      <LogoMark className="size-8" />
      <span className={clsx('font-display text-[19px] font-semibold tracking-tight', tone === 'light' ? 'text-white' : 'text-ink-900')}>
        AuraCash
      </span>
    </Link>
  );
}
