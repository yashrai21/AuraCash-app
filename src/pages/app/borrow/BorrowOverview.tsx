import { Link } from 'react-router-dom';
import { ArrowRight, CalendarClock, FileText, HandCoins, Plus, Wallet } from 'lucide-react';
import { Card, CardHeader, EmptyState, ErrorState, PageHeader, PageSkeleton, Stat, ButtonLink, Alert, buttonClass } from '../../../ui';
import { useBorrowerDashboard, useMe, useMyRequests, usePurposeLabel } from '../../../lib/queries';
import { date, money, months, relative } from '../../../lib/format';
import { KycNotice, RequestBadge } from '../shared';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export default function BorrowOverview() {
  const { data: me } = useMe();
  const dash = useBorrowerDashboard();
  const reqs = useMyRequests();
  const purpose = usePurposeLabel();

  if (dash.isLoading || reqs.isLoading) return <PageSkeleton />;
  if (dash.error || reqs.error) return <ErrorState error={dash.error ?? reqs.error} onRetry={() => { dash.refetch(); reqs.refetch(); }} />;
  const d = dash.data;
  const requests = reqs.data ?? [];
  const withOffers = requests.filter((r) => r.status === 'approved' && (r.offerCount ?? 0) > 0);

  return (
    <>
      <PageHeader
        eyebrow="Borrow"
        title={`${greeting()}, ${me?.fullName?.split(' ')[0] ?? ''}`}
        description="Your requests, offers and repayments at a glance."
        actions={<ButtonLink to="/app/borrow/requests/new" icon={<Plus className="size-4" />}>New cash request</ButtonLink>}
      />
      <KycNotice status={me!.kycStatus} action="request cash" />

      {d.awaitingMyConfirmation > 0 && (
        <Alert tone="warning" title="A payment is waiting for your confirmation" className="mb-6"
          action={<Link to="/app/transactions" className={buttonClass('secondary', 'sm')}>Review</Link>}>
          Your lender has recorded a transfer to you. Confirm once it shows in your bank account.
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat emphasis label="Outstanding" value={money(d.outstandingPaise)} sub={d.activeLoans ? `${d.activeLoans} active loan${d.activeLoans > 1 ? 's' : ''}` : 'No active loans'} icon={<Wallet />} />
        <Stat label="Next payment" value={d.nextInstallment ? money(d.nextInstallment.amountPaise) : '—'}
          sub={d.nextInstallment ? `${d.nextInstallment.overdue ? 'Overdue since' : 'Due'} ${date(d.nextInstallment.dueDate)}` : 'Nothing due'} icon={<CalendarClock />} />
        <Stat label="Offers to review" value={d.pendingOffers} sub={`${d.openRequests} open request${d.openRequests === 1 ? '' : 's'}`} icon={<HandCoins />} />
        <Stat label="Total repaid" value={money(d.totalRepaidPaise)} sub={`of ${money(d.totalBorrowedPaise)} borrowed`} icon={<FileText />} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader title="Recent requests" action={requests.length > 0 && <Link to="/app/borrow/requests" className="text-[13px] font-medium text-brand-700 hover:text-brand-800">View all</Link>} />
          {requests.length === 0 ? (
            <EmptyState icon={<FileText />} title="No cash requests yet"
              description="Tell lenders how much you need, what it’s for, and how long you need to repay."
              action={<ButtonLink to="/app/borrow/requests/new" size="sm" icon={<Plus className="size-4" />}>Create a request</ButtonLink>} />
          ) : (
            <ul className="divide-y divide-ink-100 border-t border-ink-100">
              {requests.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <Link to={`/app/borrow/requests/${r.id}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-ink-25 sm:px-6">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink-900 tnum">{money(r.amountPaise)} <span className="font-normal text-ink-500">· {purpose(r.purpose)}</span></p>
                      <p className="mt-0.5 text-xs text-ink-500">{r.reference} · {months(r.tenureMonths)} · {relative(r.createdAt)}</p>
                    </div>
                    {(r.offerCount ?? 0) > 0 && r.status === 'approved' && <span className="hidden text-xs font-medium text-brand-700 sm:block">{r.offerCount} offer{r.offerCount! > 1 ? 's' : ''}</span>}
                    <RequestBadge status={r.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Next instalment" />
            <div className="px-5 pb-5 sm:px-6">
              {d.nextInstallment ? (
                <div className="rounded-xl bg-ink-25 p-4 ring-1 ring-ink-100">
                  <p className="text-xs text-ink-500">{d.nextInstallment.reference} · Instalment {d.nextInstallment.seq}</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-ink-900 tnum">{money(d.nextInstallment.amountPaise)}</p>
                  <p className={`mt-0.5 text-sm ${d.nextInstallment.overdue ? 'font-medium text-red-600' : 'text-ink-500'}`}>
                    {d.nextInstallment.status === 'payment_reported' ? 'Payment awaiting lender confirmation' : `${d.nextInstallment.overdue ? 'Overdue — was due' : 'Due'} ${date(d.nextInstallment.dueDate)}`}
                  </p>
                  <ButtonLink to={`/app/agreements/${d.nextInstallment.agreementId}`} size="sm" variant="secondary" className="mt-4 w-full">Open loan <ArrowRight className="size-3.5" /></ButtonLink>
                </div>
              ) : (
                <p className="text-sm text-ink-500">No repayments due. Instalments appear here once a loan is funded.</p>
              )}
            </div>
          </Card>
          {withOffers.length > 0 && (
            <Card className="border-brand-200 bg-brand-50/40">
              <CardHeader title="Offers waiting for you" description="Compare rates and accept the one that suits you." />
              <ul className="space-y-2 px-5 pb-5 sm:px-6">
                {withOffers.map((r) => (
                  <li key={r.id}>
                    <Link to={`/app/borrow/requests/${r.id}`} className="flex items-center justify-between rounded-xl bg-surface px-4 py-3 text-sm ring-1 ring-brand-100 hover:ring-brand-300">
                      <span className="font-medium text-ink-900 tnum">{money(r.amountPaise)}</span>
                      <span className="text-brand-700">{r.offerCount} offer{r.offerCount! > 1 ? 's' : ''} →</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
