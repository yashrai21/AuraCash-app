import { Link } from 'react-router-dom';
import { ArrowDownToLine, ArrowRight, PlusCircle, ArrowUpFromLine, BellRing, CheckCircle2, Inbox, Search, Store, Wallet } from 'lucide-react';
import { useCashDashboard, useCashExchanges, useConfig, useMe, useMyCashPoint } from '../../../lib/queries';
import { money } from '../../../lib/format';
import { Alert, ButtonLink, Card, ErrorState, PageHeader, PageSkeleton, Stat } from '../../../ui';
import { KycNotice, SectionTitle } from '../shared';
import { ExchangeRow } from './shared';
import { OpenRequests } from './OpenRequests';

export default function CashOverview() {
  const { data: me } = useMe();
  const policy = useConfig().data?.cashPolicy;
  const d = useCashDashboard();
  const point = useMyCashPoint();
  const recent = useCashExchanges('customer');
  if (d.isLoading || !me) return <PageSkeleton />;
  if (d.error) return <ErrorState error={d.error} onRetry={() => d.refetch()} />;
  const s = d.data;
  return (
    <>
      <PageHeader eyebrow="Cash" title="Cash exchange"
        description="Swap physical cash and online money with KYC-verified cash givers near you. AuraCash never holds the money; both sides confirm every step."
        actions={<div className="flex flex-wrap gap-2">
          <ButtonLink to="/app/cash/find" variant="secondary" icon={<Search className="size-4" />}>Find a cash point</ButtonLink>
          <ButtonLink to="/app/cash/request" icon={<PlusCircle className="size-4" />}>Request cash</ButtonLink>
        </div>} />
      <KycNotice status={me.kycStatus} action="exchange cash" />

      {s.needsMyAction > 0 && (
        <Alert tone="brand" title={`${s.needsMyAction} exchange${s.needsMyAction === 1 ? '' : 's'} waiting for your confirmation`} className="mb-6"
          action={<ButtonLink to={s.incomingRequests || s.giverActiveExchanges ? '/app/cash/exchanges?as=giver' : '/app/cash/exchanges'} size="sm">Review</ButtonLink>}>
          The other member has recorded their side. Check your account or the cash, then confirm.
        </Alert>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {[
          { to: '/app/cash/request?direction=cash_out', icon: <ArrowDownToLine className="size-5" />, tone: 'bg-emerald-50 text-emerald-700', t: 'Get cash', b: 'Pay a cash giver online by UPI or bank transfer, and collect the cash in person.' },
          { to: '/app/cash/request?direction=cash_in', icon: <ArrowUpFromLine className="size-5" />, tone: 'bg-brand-50 text-brand-700', t: 'Deposit cash', b: 'Hand a cash giver your cash, and receive the money in your UPI account.' },
        ].map((x) => (
          <Link key={x.t} to={x.to} aria-label={`${x.t}: post a request`}
            className="group rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">
            <Card as="div" className="flex h-full items-center gap-4 p-5 transition group-hover:border-brand-300 group-hover:shadow-md">
              <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${x.tone}`}>{x.icon}</span>
              <div className="min-w-0 flex-1"><p className="font-semibold text-ink-900">{x.t}</p><p className="mt-0.5 text-sm text-ink-500">{x.b}</p></div>
              <ArrowRight className="size-5 shrink-0 text-ink-400 transition group-hover:translate-x-0.5 group-hover:text-brand-600" />
            </Card>
          </Link>
        ))}
      </div>
      {policy && <p className="mt-3 text-xs text-ink-500">Exchanges of {money(policy.minAmount * 100)} – {money(policy.maxAmount * 100)} · cash giver fees capped at {policy.maxFeePercent}% · up to {policy.maxOpenExchanges} open requests at a time.</p>}

      <div className="mt-8">
        <SectionTitle action={<Link to="/app/cash/exchanges" className="text-[13px] font-medium text-brand-700">View all →</Link>}>Your exchanges</SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <Stat label="Open" value={s.myOpenExchanges} sub="Requested or in progress" icon={<Inbox />} />
          <Stat label="Completed" value={s.myCompletedExchanges} sub="Confirmed by both sides" icon={<CheckCircle2 />} />
        </div>
        {!!recent.data?.length && (
          <Card className="mt-4">
            <ul className="divide-y divide-ink-100">
              {recent.data.slice(0, 5).map((x) => <li key={x.id}><ExchangeRow x={x} /></li>)}
            </ul>
          </Card>
        )}
      </div>

      <div className="mt-8">
        <SectionTitle action={me.cashGiverEnabled ? <Link to="/app/cash/point" className="text-[13px] font-medium text-brand-700">Manage cash point →</Link> : undefined}>As a cash giver</SectionTitle>
        {!me.cashGiverEnabled ? (
          <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex gap-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-ink-50 text-ink-700 ring-1 ring-ink-200"><Store className="size-5" /></span>
              <div><p className="font-semibold text-ink-900">Run a cash point</p><p className="mt-0.5 text-sm text-ink-500">Shop owners and members with cash on hand can serve verified members nearby and earn a small fee.</p></div>
            </div>
            <ButtonLink to="/app/cash/point" variant="secondary">Become a cash giver</ButtonLink>
          </Card>
        ) : (
          <>
            {!point.isLoading && !point.data && (
              <Alert tone="warning" title="Your cash point isn’t set up" className="mb-4" action={<ButtonLink to="/app/cash/point" size="sm">Set up</ButtonLink>}>Members can’t find you until you publish your area, limits and fee.</Alert>
            )}
            {point.data && !point.data.isActive && (
              <Alert tone="info" title="Your cash point is paused" className="mb-4" action={<ButtonLink to="/app/cash/point" size="sm" variant="secondary">Resume</ButtonLink>}>Members can’t send you new requests.</Alert>
            )}
            <OpenRequests limit={3} />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="New requests" value={s.incomingRequests} sub={s.giverActiveExchanges ? `${s.giverActiveExchanges} in progress` : 'Waiting for your reply'} icon={<BellRing />} emphasis={s.incomingRequests > 0} />
              <Stat label="Cash handed out" value={money(s.cashHandedOutPaise)} sub="Completed exchanges" icon={<ArrowDownToLine />} />
              <Stat label="Cash taken in" value={money(s.cashTakenInPaise)} sub="Completed deposits" icon={<ArrowUpFromLine />} />
              <Stat label="Fees earned" value={money(s.feesEarnedPaise)} sub={`${s.giverCompletedExchanges} completed`} icon={<Wallet />} />
            </div>
          </>
        )}
      </div>
    </>
  );
}
