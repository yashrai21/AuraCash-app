import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAction, usePurposeLabel } from '../../../lib/queries';
import { dateTime, money, months, percent } from '../../../lib/format';
import { occupationLabel } from '../../../lib/labels';
import { Button, Card, EmptyState, ErrorState, Field, Modal, PageHeader, PageSkeleton, Segmented, Textarea } from '../../../ui';
import { RequestBadge } from '../shared';

export default function AdminRequests() {
  const [scope, setScope] = useState<'queue' | 'all'>('queue');
  const q = useQuery({ queryKey: ['admin', 'requests', scope], queryFn: () => api.get<{ items: any[] }>(`/admin/requests${scope === 'all' ? '?status=all' : ''}`) });
  const purpose = usePurposeLabel();
  const [rejecting, setRejecting] = useState<any>(null);
  const [note, setNote] = useState('');
  const inv = [['admin']];
  const start = useAction((id: string) => api.post(`/admin/requests/${id}/start-review`), { success: 'Moved to review', invalidate: inv });
  const decide = useAction(({ id, body }: { id: string; body: object }) => api.post(`/admin/requests/${id}/decision`, body), {
    success: 'Decision recorded', invalidate: inv, onSuccess: () => { setRejecting(null); setNote(''); },
  });

  return (
    <>
      <PageHeader eyebrow="Admin" title="Request review" description="Approved requests are listed to verified lenders. Borrowers are notified of every decision." />
      <Segmented className="mb-4" value={scope} onChange={setScope} options={[{ value: 'queue', label: 'Awaiting decision' }, { value: 'all', label: 'All requests' }]} />
      <Card>
        {q.isLoading ? <PageSkeleton /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.items.length === 0 ? (
          <EmptyState icon={<Inbox />} title="Queue is clear" description="New submissions will appear here." />
        ) : (
          <ul className="divide-y divide-ink-100">
            {q.data!.items.map((r) => {
              const ratio = r.borrower.monthlyIncomePaise ? r.amountPaise / r.borrower.monthlyIncomePaise : null;
              return (
                <li key={r.id} className="px-5 py-4 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-sm font-semibold text-ink-900"><span className="tnum">{money(r.amountPaise)}</span> · {purpose(r.purpose)} · {months(r.tenureMonths)} <RequestBadge status={r.status} /></p>
                      <p className="mt-0.5 text-xs text-ink-500">{r.reference} · {r.borrower.name} · {r.borrower.city} · {occupationLabel[r.borrower.occupation] ?? '—'} · income {r.borrower.monthlyIncomePaise != null ? money(r.borrower.monthlyIncomePaise) : '—'}/mo
                        {ratio != null && <> · <span className={ratio > 3 ? 'font-medium text-amber-700' : ''}>{ratio.toFixed(1)}× income</span></>} · {r.borrower.activeLoans} active / {r.borrower.repaidLoans} repaid · max rate {r.maxInterestRate == null ? 'cap' : percent(r.maxInterestRate)}</p>
                      {r.purposeDetails && <p className="mt-2 max-w-2xl text-sm text-ink-600">{r.purposeDetails}</p>}
                      <p className="mt-1 text-xs text-ink-400">Submitted {dateTime(r.submittedAt)}</p>
                    </div>
                    {['submitted', 'under_review'].includes(r.status) && (
                      <div className="flex gap-2">
                        {r.status === 'submitted' && <Button size="sm" variant="ghost" loading={start.isPending && start.variables === r.id} onClick={() => start.mutate(r.id)}>Start review</Button>}
                        <Button size="sm" variant="danger" onClick={() => setRejecting(r)}>Reject</Button>
                        <Button size="sm" loading={decide.isPending && decide.variables?.id === r.id} onClick={() => decide.mutate({ id: r.id, body: { decision: 'approve' } })}>Approve & list</Button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Modal open={!!rejecting} onClose={() => setRejecting(null)} size="sm" title="Reject request" description={rejecting ? `${rejecting.reference} · ${money(rejecting.amountPaise)}` : undefined}
        footer={<><Button variant="secondary" onClick={() => setRejecting(null)}>Cancel</Button><Button variant="danger" disabled={note.trim().length < 5} loading={decide.isPending} onClick={() => decide.mutate({ id: rejecting.id, body: { decision: 'reject', note } })}>Reject</Button></>}>
        <Field label="Reason (shown to the borrower)" htmlFor="note"><Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </Modal>
    </>
  );
}
