import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Plus } from 'lucide-react';
import { ButtonLink, Card, EmptyState, ErrorState, PageHeader, PageSkeleton, Segmented } from '../../../ui';
import { useMyRequests, usePurposeLabel } from '../../../lib/queries';
import { date, money, months } from '../../../lib/format';
import { RequestBadge } from '../shared';

const groups = {
  open: ['draft', 'submitted', 'under_review', 'approved', 'offer_accepted'],
  funded: ['active', 'repaid'],
  closed: ['rejected', 'cancelled', 'expired'],
} as const;

export default function RequestsList() {
  const { data, isLoading, error, refetch } = useMyRequests();
  const purpose = usePurposeLabel();
  const [tab, setTab] = useState<'all' | keyof typeof groups>('all');
  if (isLoading) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  const rows = (data ?? []).filter((r) => tab === 'all' || (groups[tab] as readonly string[]).includes(r.status));

  return (
    <>
      <PageHeader eyebrow="Borrow" title="Cash requests" description="Track every request from draft to repayment."
        actions={<ButtonLink to="/app/borrow/requests/new" icon={<Plus className="size-4" />}>New request</ButtonLink>} />
      <Segmented className="mb-4" value={tab} onChange={setTab} ariaLabel="Filter requests"
        options={[{ value: 'all', label: 'All' }, { value: 'open', label: 'Open' }, { value: 'funded', label: 'Funded' }, { value: 'closed', label: 'Closed' }]} />
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon={<FileText />} title={tab === 'all' ? 'No cash requests yet' : 'Nothing here'}
            description={tab === 'all' ? 'Create your first request to start receiving offers from verified lenders.' : 'No requests match this filter.'}
            action={tab === 'all' && <ButtonLink to="/app/borrow/requests/new" size="sm">Create a request</ButtonLink>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-100 text-left text-xs font-medium text-ink-500">
                  <th className="px-5 py-3 font-medium sm:px-6">Request</th>
                  <th className="px-3 py-3 font-medium">Purpose</th>
                  <th className="px-3 py-3 text-right font-medium">Amount</th>
                  <th className="hidden px-3 py-3 font-medium md:table-cell">Tenure</th>
                  <th className="hidden px-3 py-3 font-medium md:table-cell">Created</th>
                  <th className="px-5 py-3 text-right font-medium sm:px-6">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map((r) => (
                  <tr key={r.id} className="group relative hover:bg-ink-25">
                    <td className="px-5 py-3.5 sm:px-6">
                      <Link to={`/app/borrow/requests/${r.id}`} className="font-medium text-ink-900 after:absolute after:inset-0">{r.reference}</Link>
                      {r.status === 'approved' && (r.offerCount ?? 0) > 0 && <p className="text-xs text-brand-700">{r.offerCount} offer{r.offerCount! > 1 ? 's' : ''} to review</p>}
                    </td>
                    <td className="px-3 py-3.5 text-ink-600">{purpose(r.purpose)}</td>
                    <td className="px-3 py-3.5 text-right font-semibold text-ink-900 tnum">{money(r.amountPaise)}</td>
                    <td className="hidden px-3 py-3.5 text-ink-600 md:table-cell">{months(r.tenureMonths)}</td>
                    <td className="hidden px-3 py-3.5 text-ink-500 md:table-cell">{date(r.createdAt)}</td>
                    <td className="px-5 py-3.5 text-right sm:px-6"><RequestBadge status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
