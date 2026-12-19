import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HandCoins } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAction, useMyOffers, usePurposeLabel } from '../../../lib/queries';
import { date, money, months, percent } from '../../../lib/format';
import { Button, ButtonLink, Card, EmptyState, ErrorState, PageHeader, PageSkeleton, Segmented } from '../../../ui';
import { OfferBadge } from '../shared';

export default function MyOffers() {
  const { data, isLoading, error, refetch } = useMyOffers();
  const purpose = usePurposeLabel();
  const [tab, setTab] = useState<'pending' | 'accepted' | 'closed'>('pending');
  const withdraw = useAction((id: string) => api.post(`/lender/offers/${id}/withdraw`), { success: 'Offer withdrawn', invalidate: [['offers'], ['marketplace']] });
  if (isLoading) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  const all = data ?? [];
  const rows = all.filter((o) => (tab === 'closed' ? ['rejected', 'withdrawn', 'expired'].includes(o.status) : o.status === tab));
  const count = (s: typeof tab) => all.filter((o) => (s === 'closed' ? ['rejected', 'withdrawn', 'expired'].includes(o.status) : o.status === s)).length;

  return (
    <>
      <PageHeader eyebrow="Lend" title="My offers" description="Track offers you’ve made and their outcomes." />
      <Segmented className="mb-4" value={tab} onChange={setTab} ariaLabel="Filter offers" options={[
        { value: 'pending', label: `Pending (${count('pending')})` }, { value: 'accepted', label: `Accepted (${count('accepted')})` }, { value: 'closed', label: 'Closed' },
      ]} />
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon={<HandCoins />} title={tab === 'pending' ? 'No pending offers' : tab === 'accepted' ? 'No accepted offers yet' : 'No closed offers'}
            description={tab === 'pending' ? 'Browse reviewed requests and make an offer at your rate.' : undefined}
            action={tab === 'pending' && <ButtonLink to="/app/lend/marketplace" size="sm">Open marketplace</ButtonLink>} />
        ) : (
          <ul className="divide-y divide-ink-100">
            {rows.map((o) => (
              <li key={o.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-900"><span className="tnum">{money(o.amountPaise)}</span> to {o.borrowerName} <span className="font-normal text-ink-500">· {purpose(o.request.purpose)}</span></p>
                  <p className="mt-0.5 text-xs text-ink-500">{o.request.reference} · {percent(o.interestRate)} p.a. · {months(o.request.tenureMonths)} · ≈{money(o.estimatedInstallmentPaise)}/mo · offered {date(o.createdAt)}</p>
                </div>
                <div className="flex items-center gap-3">
                  <OfferBadge status={o.status} />
                  {o.status === 'pending' && <Button size="sm" variant="ghost" loading={withdraw.isPending && withdraw.variables === o.id} onClick={() => withdraw.mutate(o.id)}>Withdraw</Button>}
                  {o.status === 'pending' && <Link to={`/app/lend/marketplace/${o.requestId}`} className="text-[13px] font-medium text-brand-700">View</Link>}
                  {o.agreementId && <ButtonLink size="sm" variant="secondary" to={`/app/agreements/${o.agreementId}`}>Agreement</ButtonLink>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
