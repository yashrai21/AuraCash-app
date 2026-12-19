import { Link } from 'react-router-dom';
import { ArrowRight, Banknote, CircleDollarSign, Info, PiggyBank, Store, TrendingUp, Wallet } from 'lucide-react';
import { Alert, ButtonLink, Card, CardHeader, EmptyState, ErrorState, PageHeader, PageSkeleton, Stat, buttonClass } from '../../../ui';
import { RepaymentChart } from '../../../ui/RepaymentChart';
import { useAgreements, useLenderDashboard, useMe } from '../../../lib/queries';
import { date, money } from '../../../lib/format';
import { AgreementBadge, KycNotice } from '../shared';
import { ActivateLending } from './ActivateLending';

export default function LendOverview() {
  const { data: me } = useMe();
  if (!me?.lenderEnabled) return <ActivateLending />;
  return <Dashboard />;
}

function Dashboard() {
  const { data: me } = useMe();
  const dash = useLenderDashboard();
  const ags = useAgreements('lender');
  if (dash.isLoading || ags.isLoading) return <PageSkeleton />;
  if (dash.error || ags.error) return <ErrorState error={dash.error ?? ags.error} onRetry={() => { dash.refetch(); ags.refetch(); }} />;
  const d = dash.data;
  const actionNeeded = (ags.data ?? []).filter((a) => a.status === 'awaiting_disbursement');
  const active = (ags.data ?? []).filter((a) => a.status === 'active');

  return (
    <>
      <PageHeader eyebrow="Lend" title="Lending overview" description="Your capital, offers and repayments — calculated from confirmed transactions only."
        actions={<ButtonLink to="/app/lend/marketplace" icon={<Store className="size-4" />}>Browse marketplace</ButtonLink>} />
      <KycNotice status={me!.kycStatus} action="make lending offers" />

      {d.awaitingMyConfirmation > 0 && (
        <Alert tone="warning" title={`${d.awaitingMyConfirmation} repayment${d.awaitingMyConfirmation > 1 ? 's' : ''} to confirm`} className="mb-6"
          action={<Link to="/app/transactions" className={buttonClass('secondary', 'sm')}>Review</Link>}>
          Borrowers have recorded payments to you. Confirm once they reach your bank account.
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat emphasis label="Outstanding principal" value={money(d.outstandingPrincipalPaise)} sub={`${d.activeAgreements} active agreement${d.activeAgreements === 1 ? '' : 's'}`} icon={<Wallet />} />
        <Stat label="Total lent" value={money(d.deployedPaise)} sub={`${d.completedAgreements} fully repaid`} icon={<Banknote />} />
        <Stat label="Repayments received" value={money(d.receivedPaise)} sub={<>Interest earned <span className="font-medium text-emerald-700 tnum">{money(d.interestEarnedPaise)}</span></>} icon={<TrendingUp />} />
        <Stat label="Pending offers" value={d.pendingOffers} sub={d.pendingOffers ? `${money(d.pendingOfferAmountPaise)} if all accepted` : 'No open offers'} icon={<CircleDollarSign />} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader title="Repayment schedule" description="Expected instalments across your active loans, next 6 months" />
          <div className="px-5 pb-5 sm:px-6"><RepaymentChart data={d.repaymentsByMonth} /></div>
          {d.overdueInstallments > 0 && <p className="border-t border-ink-100 px-6 py-3 text-sm text-red-600">{d.overdueInstallments} instalment{d.overdueInstallments > 1 ? 's are' : ' is'} overdue.</p>}
        </Card>
        <div className="space-y-6">
          <Card className="p-5 sm:p-6">
            <div className="flex items-center gap-2 text-[13px] font-medium text-ink-500"><PiggyBank className="size-4" />Available lending balance</div>
            <p className="mt-3 font-display text-2xl font-semibold text-ink-400">Not linked</p>
            <p className="mt-2 flex gap-2 text-xs leading-relaxed text-ink-500"><Info className="mt-0.5 size-3.5 shrink-0" />AuraCash doesn’t hold funds, so there’s no verified balance to show. You fund each loan directly from your bank account.</p>
          </Card>
          <Card>
            <CardHeader title="Needs your action" />
            {actionNeeded.length === 0 ? (
              <p className="px-6 pb-6 text-sm text-ink-500">Nothing to do right now.</p>
            ) : (
              <ul className="space-y-2 px-5 pb-5 sm:px-6">
                {actionNeeded.map((a) => (
                  <li key={a.id}>
                    <Link to={`/app/agreements/${a.id}`} className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-sm hover:border-amber-300">
                      <span><span className="font-semibold text-ink-900 tnum">{money(a.principalPaise)}</span> <span className="text-ink-600">to {a.counterpartyName}</span></span>
                      <span className="font-medium text-amber-800">Disburse →</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card className="mt-6">
        <CardHeader title="Active agreements" action={<Link to="/app/lend/agreements" className="text-[13px] font-medium text-brand-700">View all</Link>} />
        {active.length === 0 ? (
          <EmptyState icon={<Store />} title="No active loans yet" description="Make offers on reviewed requests in the marketplace. Accepted offers show up here once funded."
            action={<ButtonLink to="/app/lend/marketplace" size="sm">Browse requests <ArrowRight className="size-3.5" /></ButtonLink>} />
        ) : (
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {active.slice(0, 5).map((a) => (
              <li key={a.id}>
                <Link to={`/app/agreements/${a.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-ink-25 sm:px-6">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink-900">{a.counterpartyName} <span className="font-normal text-ink-500">· {a.reference}</span></p>
                    <p className="mt-0.5 text-xs text-ink-500">{a.paidInstallments}/{a.tenureMonths} paid{a.nextInstallment ? ` · next ${money(a.nextInstallment.amountPaise)} on ${date(a.nextInstallment.dueDate)}` : ''}</p>
                  </div>
                  <span className="hidden text-sm font-semibold text-ink-900 tnum sm:block">{money(a.principalPaise)}</span>
                  <AgreementBadge status={a.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
