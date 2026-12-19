import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Scale } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAction } from '../../../lib/queries';
import { dateTime, money } from '../../../lib/format';
import { cashDirection } from '../../../lib/labels';
import type { CashExchange, CashExchangeStatus } from '../../../lib/types';
import { Button, Card, EmptyState, ErrorState, Field, Modal, PageHeader, PageSkeleton, Segmented, Textarea } from '../../../ui';
import { CashBadge, DirectionIcon } from '../cash/shared';

export default function AdminCash() {
  const [status, setStatus] = useState<CashExchangeStatus>('disputed');
  const q = useQuery({ queryKey: ['admin', 'cash', status], queryFn: async () => (await api.get<{ exchanges: CashExchange[] }>(`/admin/cash/exchanges?status=${status}`)).exchanges });
  const [resolving, setResolving] = useState<{ x: CashExchange; outcome: 'completed' | 'cancelled' } | null>(null);
  const [note, setNote] = useState('');
  const resolve = useAction(() => api.post(`/admin/cash/exchanges/${resolving!.x.id}/resolve`, { outcome: resolving!.outcome, note }), {
    success: 'Dispute resolved', invalidate: [['admin']], onSuccess: () => { setResolving(null); setNote(''); },
  });
  return (
    <>
      <PageHeader eyebrow="Admin" title="Cash exchanges" description="Resolve disputes after speaking to both members. Each decision is logged and both members are notified." />
      <Segmented className="mb-4" value={status} onChange={setStatus} ariaLabel="Status"
        options={(['disputed', 'accepted', 'requested', 'completed', 'cancelled'] as const).map((s) => ({ value: s, label: s === 'accepted' ? 'In progress' : s[0].toUpperCase() + s.slice(1) }))} />
      <Card>
        {q.isLoading ? <PageSkeleton /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.length === 0 ? (
          <EmptyState icon={<Scale />} title={status === 'disputed' ? 'No open disputes' : 'Nothing here'} description="Exchanges with this status will appear here." />
        ) : (
          <ul className="divide-y divide-ink-100">
            {q.data!.map((x) => (
              <li key={x.id} className="flex flex-wrap items-start gap-4 px-5 py-4 sm:px-6">
                <DirectionIcon direction={x.direction} />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-ink-900"><span className="tnum">{money(x.cashPaise)}</span> · {cashDirection[x.direction].label} <CashBadge status={x.status} /></p>
                  <p className="mt-0.5 text-xs text-ink-500">{x.reference} · {x.point.displayName}, {x.point.area} · created {dateTime(x.createdAt)}</p>
                  <p className="mt-1 text-xs text-ink-600">
                    Giver: {x.parties?.giver.name} ({x.parties?.giver.phone ?? '—'}) · Member: {x.parties?.customer.name} ({x.parties?.customer.phone ?? '—'})
                  </p>
                  <p className="mt-1 text-xs text-ink-600">
                    Online {money(x.onlinePaise)}: {x.online.ref ? `${x.online.method?.toUpperCase()} ${x.online.ref}${x.online.confirmedAt ? ' · confirmed' : ' · not confirmed'}` : 'not recorded'}
                    {' · '}Cash: {x.cashConfirmedAt ? 'confirmed' : 'not confirmed'}
                  </p>
                  {x.status === 'disputed' && x.closeReason && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-900">“{x.closeReason}”</p>}
                  {x.resolutionNote && <p className="mt-2 text-xs text-ink-500">Resolution: {x.resolutionNote}</p>}
                </div>
                {x.status === 'disputed' && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setResolving({ x, outcome: 'cancelled' })}>Mark cancelled</Button>
                    <Button size="sm" onClick={() => setResolving({ x, outcome: 'completed' })}>Mark completed</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="mt-3 text-xs text-ink-500">Need the money to move back? AuraCash doesn’t hold funds — agree the refund with both members, then record the outcome here. <Link to="/app/admin/users" className="underline">Suspend a member</Link> if needed.</p>
      <Modal open={!!resolving} onClose={() => setResolving(null)} size="sm"
        title={resolving?.outcome === 'completed' ? 'Mark as completed' : 'Mark as cancelled'}
        description={resolving ? `${resolving.x.reference} · ${money(resolving.x.cashPaise)}` : undefined}
        footer={<><Button variant="secondary" onClick={() => setResolving(null)}>Back</Button><Button loading={resolve.isPending} disabled={note.trim().length < 5} onClick={() => resolve.mutate(undefined)}>Record decision</Button></>}>
        <Field label="Decision note (shown to both members)" htmlFor="note"><Textarea id="note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </Modal>
    </>
  );
}
