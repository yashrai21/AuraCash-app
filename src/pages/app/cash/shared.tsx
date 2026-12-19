import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowDownToLine, ArrowUpFromLine, Check, ChevronRight, Clock } from 'lucide-react';
import { money, relative } from '../../../lib/format';
import { Badge } from '../../../ui';
import { cashDirection, cashStatus } from '../../../lib/labels';
import type { CashDirection, CashExchange, CashExchangeStatus } from '../../../lib/types';

export const CashBadge = ({ status }: { status: CashExchangeStatus }) => <Badge tone={cashStatus[status].tone}>{cashStatus[status].label}</Badge>;

/** Same rounding as the server: fee in whole paise. */
export const feeFor = (cashPaise: number, feeRate: number) => Math.round((cashPaise * Math.round(feeRate * 100)) / 10_000);

export function DirectionIcon({ direction, className }: { direction: CashDirection; className?: string }) {
  return (
    <span className={clsx('flex size-10 shrink-0 items-center justify-center rounded-xl ring-1',
      direction === 'cash_out' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-brand-50 text-brand-700 ring-brand-200', className)}>
      {direction === 'cash_out' ? <ArrowDownToLine className="size-[18px]" /> : <ArrowUpFromLine className="size-[18px]" />}
    </span>
  );
}

/** What the viewer hands over and gets back, in plain words. */
export function exchangeSummary(x: Pick<CashExchange, 'direction' | 'role' | 'cashPaise' | 'onlinePaise'>) {
  const giverView = x.role === 'giver';
  const memberGetsCash = x.direction === 'cash_out';
  const iGetCash = giverView ? !memberGetsCash : memberGetsCash;
  return iGetCash
    ? { give: { kind: 'online' as const, paise: x.onlinePaise }, get: { kind: 'cash' as const, paise: x.cashPaise } }
    : { give: { kind: 'cash' as const, paise: x.cashPaise }, get: { kind: 'online' as const, paise: x.onlinePaise } };
}

/** The four steps of an exchange, ticked off from real confirmations. */
export function ExchangeSteps({ x }: { x: CashExchange }) {
  const terminal = ['declined', 'cancelled', 'expired'].includes(x.status);
  const payer = x.direction === 'cash_out' ? 'Member' : 'Cash giver';
  const payee = x.direction === 'cash_out' ? 'cash giver' : 'member';
  const steps: { label: string; sub: string; done: boolean }[] = [
    { label: 'Accepted', sub: 'Cash giver agrees to meet', done: !!x.acceptedAt },
    { label: 'Online payment sent', sub: `${payer} records the UTR`, done: !!x.online.reportedAt || !!x.online.confirmedAt },
    { label: 'Payment received', sub: `Confirmed by the ${payee}`, done: !!x.online.confirmedAt },
    { label: 'Cash received', sub: `Confirmed by the ${payer.toLowerCase()}`, done: !!x.cashConfirmedAt },
  ];
  const current = terminal ? -1 : steps.findIndex((s) => !s.done);
  return (
    <ol className="grid gap-3 sm:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.label} className={clsx('flex items-start gap-3 rounded-xl border p-3 sm:flex-col sm:gap-2',
          s.done ? 'border-emerald-200 bg-emerald-50/60' : i === current && x.status === 'accepted' ? 'border-brand-200 bg-brand-50/60' : 'border-ink-200 bg-surface')}>
          <span className={clsx('flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
            s.done ? 'bg-emerald-600 text-white' : i === current && x.status === 'accepted' ? 'border-2 border-brand-500 text-brand-700' : 'bg-ink-100 text-ink-400')}>
            {s.done ? <Check className="size-3.5" /> : i === current && x.status === 'accepted' ? <Clock className="size-3" /> : i + 1}
          </span>
          <div>
            <p className={clsx('text-[13px] font-semibold', s.done ? 'text-emerald-900' : 'text-ink-800')}>{s.label}</p>
            <p className="text-xs text-ink-500">{s.sub}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Money({ kind, children }: { kind: 'cash' | 'online'; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="tnum font-semibold text-ink-900">{children}</span>
      <span className={clsx('rounded-md px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wide',
        kind === 'cash' ? 'bg-emerald-50 text-emerald-700' : 'bg-brand-50 text-brand-700')}>{kind === 'cash' ? 'Cash' : 'Online'}</span>
    </span>
  );
}

/** One exchange in a list: amount, type, status and where. */
export function ExchangeRow({ x, asGiver = false }: { x: CashExchange; asGiver?: boolean }) {
  const where = [x.point.area, x.point.city].filter(Boolean).join(', ');
  const who = asGiver ? x.counterparty.name : x.isOpenRequest ? 'Waiting for a nearby cash giver' : x.point.displayName;
  return (
    <Link to={`/app/cash/exchanges/${x.id}${asGiver ? '?as=giver' : ''}`} className="flex items-center gap-4 px-5 py-4 hover:bg-ink-25 sm:px-6">
      <DirectionIcon direction={x.direction} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-900">
          <span className="tnum">{money(x.cashPaise)}</span> · {cashDirection[x.direction].label} <CashBadge status={x.status} />
        </p>
        <p className="truncate text-xs text-ink-500">{x.reference} · {who}{where ? ` · ${where}` : ''} · {relative(x.createdAt)}</p>
      </div>
      <ChevronRight className="size-4 text-ink-400" />
    </Link>
  );
}
