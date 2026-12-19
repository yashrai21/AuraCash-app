import { useNavigate } from 'react-router-dom';
import { Clock, MapPin } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAction, useOpenCashRequests } from '../../../lib/queries';
import { money, percent, relative } from '../../../lib/format';
import { cashDirection } from '../../../lib/labels';
import type { CashExchange, OpenCashRequest } from '../../../lib/types';
import { Alert, Badge, Button, ButtonLink, Card, CardHeader, Skeleton } from '../../../ui';
import { DirectionIcon, Money } from './shared';

/** Requests posted near this cash giver that nobody has taken yet. */
export function OpenRequests({ limit }: { limit?: number }) {
  const q = useOpenCashRequests();
  if (q.isLoading) return <Skeleton className="mb-5 h-28" />;
  if (q.error || !q.data) return null;
  const { requests, reason } = q.data;
  if (reason === 'no_point') {
    return <Alert tone="warning" title="Set up your cash point to see requests near you" className="mb-5" action={<ButtonLink to="/app/cash/point" size="sm">Set up</ButtonLink>}>Open requests are matched to your cash point’s area, services and limits.</Alert>;
  }
  if (reason === 'paused') {
    return <Alert tone="info" title="Your cash point is paused" className="mb-5" action={<ButtonLink to="/app/cash/point" size="sm" variant="secondary">Resume</ButtonLink>}>Resume it to see and accept requests near you.</Alert>;
  }
  if (reason) return null;
  const shown = limit ? requests.slice(0, limit) : requests;
  return (
    <Card className="mb-5">
      <CardHeader title={`Open requests near you${requests.length ? ` (${requests.length})` : ''}`}
        description="Members in your area who need cash or want to deposit. The first cash giver to accept is matched." />
      {shown.length === 0 ? (
        <p className="border-t border-ink-100 px-5 py-6 text-sm text-ink-500 sm:px-6">No open requests in your area right now. This list refreshes every 30 seconds.</p>
      ) : (
        <ul className="divide-y divide-ink-100 border-t border-ink-100">
          {shown.map((r) => <OpenRequestRow key={r.id} r={r} />)}
        </ul>
      )}
    </Card>
  );
}

function OpenRequestRow({ r }: { r: OpenCashRequest }) {
  const navigate = useNavigate();
  const accept = useAction(() => api.post<{ exchange: CashExchange }>(`/cash/open-requests/${r.id}/accept`), {
    success: 'Accepted. The member can now see your meeting point.',
    invalidate: [['cash']],
    onSuccess: (res) => navigate(`/app/cash/exchanges/${res.exchange.id}?as=giver`),
  });
  const memberGetsCash = r.direction === 'cash_out';
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
      <DirectionIcon direction={r.direction} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-900">
          <span className="tnum">{money(r.cashPaise)}</span> · {cashDirection[r.direction].label}
          {r.samePincode && <Badge tone="success">Your pincode</Badge>}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
          <span>{r.member}</span>
          <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{[r.location.area, r.location.city, r.location.pincode].filter(Boolean).join(', ')}</span>
          {r.preferredTime && <span className="inline-flex items-center gap-1"><Clock className="size-3" />{r.preferredTime}</span>}
          <span>{relative(r.createdAt)}</span>
        </p>
        <p className="mt-1.5 text-xs text-ink-600">
          {memberGetsCash ? <>You hand over <Money kind="cash">{money(r.cashPaise)}</Money> and receive <Money kind="online">{money(r.onlinePaise)}</Money></>
            : <>You take <Money kind="cash">{money(r.cashPaise)}</Money> and send <Money kind="online">{money(r.onlinePaise)}</Money></>}
          {' '}· your fee {percent(r.feeRate)} = {money(r.feePaise)}
        </p>
        {r.note && <p className="mt-1 text-xs italic text-ink-500">“{r.note}”</p>}
      </div>
      <Button size="sm" loading={accept.isPending} onClick={() => accept.mutate(undefined)}>Accept</Button>
    </li>
  );
}
