import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, ChevronRight } from 'lucide-react';
import { useCashExchanges, useMe } from '../../../lib/queries';
import { money, relative } from '../../../lib/format';
import { cashDirection } from '../../../lib/labels';
import { ButtonLink, Card, EmptyState, ErrorState, PageHeader, Segmented, Skeleton } from '../../../ui';
import { CashBadge, DirectionIcon } from './shared';

export default function CashExchanges() {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const role = params.get('as') === 'giver' && me?.cashGiverEnabled ? 'giver' : 'customer';
  const q = useCashExchanges(role);
  return (
    <>
      <PageHeader eyebrow="Cash" title="Cash exchanges" description="Every request, handover and confirmation, newest first."
        actions={<ButtonLink to="/app/cash/find" size="sm">Find cash</ButtonLink>} />
      {me?.cashGiverEnabled && (
        <Segmented className="mb-4" value={role} ariaLabel="View" onChange={(v) => setParams(v === 'giver' ? { as: 'giver' } : {})}
          options={[{ value: 'customer', label: 'My requests' }, { value: 'giver', label: 'At my cash point' }]} />
      )}
      <Card>
        {q.isLoading ? <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>
          : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : q.data!.length === 0 ? (
            <EmptyState icon={<ArrowLeftRight />} title={role === 'giver' ? 'No requests yet' : 'No cash exchanges yet'}
              description={role === 'giver' ? 'Requests from members appear here. Make sure your cash point is active.' : 'Find a verified cash giver near you to get or deposit cash.'}
              action={<ButtonLink to={role === 'giver' ? '/app/cash/point' : '/app/cash/find'} size="sm">{role === 'giver' ? 'Manage cash point' : 'Find a cash point'}</ButtonLink>} />
          ) : (
            <ul className="divide-y divide-ink-100">
              {q.data!.map((x) => (
                <li key={x.id}>
                  <Link to={`/app/cash/exchanges/${x.id}${role === 'giver' ? '?as=giver' : ''}`} className="flex items-center gap-4 px-5 py-4 hover:bg-ink-25 sm:px-6">
                    <DirectionIcon direction={x.direction} />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-900">
                        <span className="tnum">{money(x.cashPaise)}</span> · {cashDirection[x.direction].label} <CashBadge status={x.status} />
                      </p>
                      <p className="truncate text-xs text-ink-500">
                        {x.reference} · {role === 'giver' ? x.counterparty.name : x.point.displayName} · {x.point.area}, {x.point.city} · {relative(x.createdAt)}
                      </p>
                    </div>
                    <ChevronRight className="size-4 text-ink-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
      </Card>
    </>
  );
}
