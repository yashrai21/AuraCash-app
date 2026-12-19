import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  ArrowLeftRight, Bell, BadgeCheck, ChevronDown, MapPin, Scale, Search, FileText, Gauge, HandCoins, Inbox, Landmark, LayoutGrid, LogOut, Menu,
  PlusCircle, Receipt, Shield, ShieldCheck, Store, User, Users, Video, X, LifeBuoy,
} from 'lucide-react';
import { Logo } from '../ui/Logo';
import { ThemeToggle } from '../ui/ThemeToggle';
import { Avatar, Badge } from '../ui';
import { useMe, useNotifications } from '../lib/queries';
import { api } from '../lib/api';
import { kycStatus } from '../lib/labels';
import type { Mode } from '../lib/types';
import { modeFromPath, useLastMode } from './mode';

interface NavItem { to: string; label: string; icon: ReactNode; end?: boolean }

const borrowNav: NavItem[] = [
  { to: '/app/borrow', label: 'Overview', icon: <LayoutGrid />, end: true },
  { to: '/app/borrow/requests', label: 'Cash requests', icon: <FileText /> },
  { to: '/app/borrow/loans', label: 'My loans', icon: <Landmark /> },
];
const lendNav: NavItem[] = [
  { to: '/app/lend', label: 'Overview', icon: <LayoutGrid />, end: true },
  { to: '/app/lend/marketplace', label: 'Marketplace', icon: <Store /> },
  { to: '/app/lend/offers', label: 'My offers', icon: <HandCoins /> },
  { to: '/app/lend/agreements', label: 'Lending agreements', icon: <Landmark /> },
];
const cashNav: NavItem[] = [
  { to: '/app/cash', label: 'Overview', icon: <LayoutGrid />, end: true },
  { to: '/app/cash/find', label: 'Find cash', icon: <Search /> },
  { to: '/app/cash/exchanges', label: 'My exchanges', icon: <ArrowLeftRight /> },
  { to: '/app/cash/point', label: 'My cash point', icon: <MapPin /> },
];
const sharedNav: NavItem[] = [
  { to: '/app/transactions', label: 'Transactions', icon: <Receipt /> },
  { to: '/app/notifications', label: 'Notifications', icon: <Bell /> },
];
const accountNav: NavItem[] = [
  { to: '/app/profile', label: 'Profile', icon: <User /> },
  { to: '/app/kyc', label: 'KYC verification', icon: <BadgeCheck /> },
  { to: '/app/security', label: 'Security', icon: <Shield /> },
];
const adminNav: NavItem[] = [
  { to: '/app/admin', label: 'Operations', icon: <Gauge />, end: true },
  { to: '/app/admin/kyc', label: 'KYC queue', icon: <ShieldCheck /> },
  { to: '/app/admin/video-kyc', label: 'Video KYC', icon: <Video /> },
  { to: '/app/admin/requests', label: 'Request review', icon: <Inbox /> },
  { to: '/app/admin/users', label: 'Members', icon: <Users /> },
  { to: '/app/admin/cash', label: 'Cash disputes', icon: <Scale /> },
];

function useLogout() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    try { await api.post('/auth/logout'); } finally {
      qc.clear();
      navigate('/login', { replace: true });
    }
  };
}

function ModeSwitch({ mode, onChange, className }: { mode: Mode; onChange: (m: Mode) => void; className?: string }) {
  return (
    <div className={clsx('grid grid-cols-3 rounded-xl bg-ink-100 p-1', className)} role="tablist" aria-label="Account mode">
      {(['borrow', 'lend', 'cash'] as const).map((m) => (
        <button key={m} role="tab" aria-selected={mode === m} onClick={() => onChange(m)}
          className={clsx('rounded-lg py-1.5 text-[13px] font-medium transition-all',
            mode === m ? 'bg-surface text-ink-900 shadow-card' : 'text-ink-500 hover:text-ink-800')}>
          {m === 'borrow' ? 'Borrow' : m === 'lend' ? 'Lend' : 'Cash'}
        </button>
      ))}
    </div>
  );
}

function SideLink({ item, onClick, badge }: { item: NavItem; onClick?: () => void; badge?: number }) {
  return (
    <NavLink to={item.to} end={item.end} onClick={onClick}
      className={({ isActive }) => clsx(
        'group flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors [&>svg]:size-[17px]',
        isActive ? 'bg-surface text-ink-900 shadow-card ring-1 ring-ink-200/80 [&>svg]:text-brand-600' : 'text-ink-600 hover:bg-ink-100/80 hover:text-ink-900 [&>svg]:text-ink-400',
      )}>
      {item.icon}
      <span className="flex-1">{item.label}</span>
      {!!badge && <span className="rounded-full bg-brand-600 px-1.5 py-px text-[11px] font-semibold text-on-brand tnum">{badge > 99 ? '99+' : badge}</span>}
    </NavLink>
  );
}

function NavSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      {title && <p className="px-3 pb-1.5 pt-5 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-400">{title}</p>}
      {children}
    </div>
  );
}

export function AppShell() {
  const { data: me } = useMe();
  const { data: notes } = useNotifications();
  const loc = useLocation();
  const navigate = useNavigate();
  const [lastMode, setLastMode] = useLastMode();
  const mode = modeFromPath(loc.pathname) ?? lastMode;
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const logout = useLogout();
  const unread = notes?.unreadCount ?? 0;

  useEffect(() => {
    const m = modeFromPath(loc.pathname);
    if (m && m !== lastMode) setLastMode(m);
    setDrawer(false);
    setMenu(false);
    window.scrollTo({ top: 0 });
  }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const switchMode = (m: Mode) => { setLastMode(m); navigate(`/app/${m}`); };
  const primary = mode === 'lend' ? lendNav : mode === 'cash' ? cashNav : borrowNav;
  const ks = kycStatus[(me?.kycStatus ?? 'not_started') as keyof typeof kycStatus];

  const sidebar = (onNav?: () => void) => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-5"><Logo to="/app" /></div>
      <div className="px-3"><ModeSwitch mode={mode} onChange={switchMode} /></div>
      <nav className="mt-3 flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
        <NavSection>
          {primary.map((i) => <SideLink key={i.to} item={i} onClick={onNav} />)}
          {mode === 'borrow' && (
            <Link to="/app/borrow/requests/new" onClick={onNav}
              className="mt-2 flex items-center gap-3 rounded-lg border border-dashed border-ink-300 px-3 py-2 text-[13.5px] font-medium text-brand-700 hover:border-brand-300 hover:bg-brand-50 [&>svg]:size-[17px]">
              <PlusCircle /> New cash request
            </Link>
          )}
          {mode === 'cash' && (
            <Link to="/app/cash/request" onClick={onNav}
              className="mt-2 flex items-center gap-3 rounded-lg border border-dashed border-ink-300 px-3 py-2 text-[13.5px] font-medium text-brand-700 hover:border-brand-300 hover:bg-brand-50 [&>svg]:size-[17px]">
              <PlusCircle /> Request cash
            </Link>
          )}
        </NavSection>
        <NavSection title="Activity">
          {sharedNav.map((i) => <SideLink key={i.to} item={i} onClick={onNav} badge={i.to === '/app/notifications' ? unread : undefined} />)}
        </NavSection>
        <NavSection title="Account">
          {accountNav.map((i) => <SideLink key={i.to} item={i} onClick={onNav} />)}
        </NavSection>
        {me?.isAdmin && (
          <NavSection title="Admin">
            {adminNav.map((i) => <SideLink key={i.to} item={i} onClick={onNav} />)}
          </NavSection>
        )}
      </nav>
      <div className="border-t border-ink-200/80 p-3">
        <Link to="/app/kyc" onClick={onNav} className="flex items-center justify-between rounded-lg px-3 py-2 text-[13px] hover:bg-ink-100/80">
          <span className="text-ink-500">Identity</span>
          <Badge tone={ks.tone}>{ks.label}</Badge>
        </Link>
      </div>
    </div>
  );

  const mobileTabs: NavItem[] = mode === 'lend'
    ? [lendNav[0], lendNav[1], lendNav[2], { to: '/app/transactions', label: 'Activity', icon: <ArrowLeftRight /> }]
    : mode === 'cash'
      ? [cashNav[0], { to: '/app/cash/request', label: 'Request', icon: <PlusCircle /> }, { ...cashNav[2], label: 'Exchanges' }, cashNav[1]]
      : [borrowNav[0], borrowNav[1], { to: '/app/borrow/requests/new', label: 'Request', icon: <PlusCircle /> }, borrowNav[2]];

  return (
    <div className="min-h-dvh bg-ink-50">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop">Skip to content</a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-ink-200/80 bg-ink-50 lg:block">{sidebar()}</aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-ink-950/40 animate-fade-in" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85%] bg-ink-50 shadow-pop animate-slide-up">
            <button onClick={() => setDrawer(false)} className="absolute right-3 top-4 rounded-lg p-2 text-ink-500 hover:bg-ink-100" aria-label="Close menu"><X className="size-5" /></button>
            {sidebar(() => setDrawer(false))}
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        {/* Top bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-ink-200/70 bg-ink-50/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <button className="-ml-1 rounded-lg p-2 text-ink-600 hover:bg-ink-100 lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu"><Menu className="size-5" /></button>
          <div className="lg:hidden"><Logo to="/app" /></div>
          <div className="hidden items-center gap-2 text-[13px] text-ink-500 lg:flex">
            <span className={clsx('size-2 rounded-full', mode === 'lend' ? 'bg-emerald-500' : mode === 'cash' ? 'bg-amber-500' : 'bg-brand-500')} />
            {mode === 'lend' ? 'Lending workspace' : mode === 'cash' ? 'Cash exchange' : 'Borrowing workspace'}
          </div>
          <div className="flex-1" />
          <ModeSwitch mode={mode} onChange={switchMode} className="hidden w-56 sm:grid lg:hidden" />
          <ThemeToggle />
          <Link to="/app/notifications" className="relative rounded-xl p-2.5 text-ink-500 hover:bg-ink-100 hover:text-ink-800" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
            <Bell className="size-[18px]" />
            {unread > 0 && <span className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-brand-600 text-[10px] font-semibold text-on-brand ring-2 ring-ink-50">{unread > 9 ? '9+' : unread}</span>}
          </Link>
          <div className="relative" ref={menuRef}>
            <button onClick={() => setMenu((v) => !v)} className="flex items-center gap-2 rounded-xl py-1.5 pl-1.5 pr-2 hover:bg-ink-100" aria-haspopup="menu" aria-expanded={menu}>
              <Avatar name={me?.fullName} size="sm" />
              <span className="hidden max-w-36 truncate text-[13px] font-medium text-ink-800 md:block">{me?.fullName}</span>
              <ChevronDown className="hidden size-3.5 text-ink-400 md:block" />
            </button>
            {menu && (
              <div role="menu" className="absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border border-ink-200 bg-surface shadow-pop animate-fade-in">
                <div className="border-b border-ink-100 px-4 py-3">
                  <p className="truncate text-sm font-semibold text-ink-900">{me?.fullName}</p>
                  <p className="truncate text-xs text-ink-500">{me?.email ?? me?.phone}</p>
                </div>
                <div className="p-1.5 text-[13.5px]">
                  {[...accountNav, { to: '/help', label: 'Help & support', icon: <LifeBuoy /> }].map((i) => (
                    <Link key={i.to} to={i.to} role="menuitem" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-ink-700 hover:bg-ink-50 [&>svg]:size-4 [&>svg]:text-ink-400">{i.icon}{i.label}</Link>
                  ))}
                  <button role="menuitem" onClick={logout} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-red-600 hover:bg-red-50"><LogOut className="size-4" />Sign out</button>
                </div>
              </div>
            )}
          </div>
        </header>

        <main id="main" className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pb-16">
          <div key={loc.pathname} className="animate-slide-up"><Outlet /></div>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-ink-200 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label="Quick">
        <div className="grid grid-cols-4">
          {mobileTabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end}
              className={({ isActive }) => clsx('flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium [&>svg]:size-5', isActive ? 'text-brand-700' : 'text-ink-500')}>
              {t.icon}{t.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
