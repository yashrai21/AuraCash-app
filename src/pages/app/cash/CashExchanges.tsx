import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight } from 'lucide-react';
import { useCashExchanges, useMe } from '../../../lib/queries';
import { ButtonLink, Card, EmptyState, ErrorState, PageHeader, Segmented, Skeleton } from '../../../ui';
import { ExchangeRow } from './shared';
import { OpenRequests } from './OpenRequests';

export default function CashExchanges() {
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const role = params.get('as') === 'giver' && me?.cashGiverEnabled ? 'giver' : 'customer';
  const q = useCashExchanges(role);
  return (
    <>
      <PageHeader eyebrow="Cash" title="Cash exchanges" description="Every request, handover and confirmation, newest first."
        actions={<ButtonLink to="/app/cash/request" size="sm">Request cash</ButtonLink>} />
      {me?.cashGiverEnabled && (
        <Segmented className="mb-4" value={role} ariaLabel="View" onChange={(v) => setParams(v === 'giver' ? { as: 'giver' } : {})}
          options={[{ value: 'customer', label: 'My requests' }, { value: 'giver', label: 'At my cash point' }]} />
      )}
      {role === 'giver' && <OpenRequests />}
      <Card>
        {q.isLoading ? <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>
          : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : q.data!.length === 0 ? (
            <EmptyState icon={<ArrowLeftRight />} title={role === 'giver' ? 'No requests yet' : 'No cash exchanges yet'}
              description={role === 'giver' ? 'Requests you accept appear here. Make sure your cash point is active.' : 'Post a request and verified cash givers near you are notified.'}
              action={<ButtonLink to={role === 'giver' ? '/app/cash/point' : '/app/cash/request'} size="sm">{role === 'giver' ? 'Manage cash point' : 'Request cash'}</ButtonLink>} />
          ) : (
            <ul className="divide-y divide-ink-100">
              {q.data!.map((x) => (
                <li key={x.id}><ExchangeRow x={x} asGiver={role === 'giver'} /></li>
              ))}
            </ul>
          )}
      </Card>
    </>
  );
}
