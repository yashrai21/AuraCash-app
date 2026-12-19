import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, BadgeCheck, Check, HandCoins, Pencil, Send, X } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAction, useMe, usePurposeLabel, useRequest } from '../../../lib/queries';
import type { BorrowerOffer } from '../../../lib/types';
import { requestStatus } from '../../../lib/labels';
import { date, daysUntil, money, months, percent } from '../../../lib/format';
import { Alert, Button, ButtonLink, Card, CardHeader, DescriptionList, EmptyState, ErrorState, Modal, PageHeader, PageSkeleton } from '../../../ui';
import { BackLink, OfferBadge, RequestBadge, RequestTimeline } from '../shared';

export default function RequestDetail() {
  const { id = '' } = useParams();
  const { data, isLoading, error, refetch } = useRequest(id);
  const { data: me } = useMe();
  const purpose = usePurposeLabel();
  const navigate = useNavigate();
  const [accepting, setAccepting] = useState<BorrowerOffer | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);

  const invalidate = [['requests']];
  const submit = useAction(() => api.post(`/requests/${id}/submit`), { success: 'Request submitted for review', invalidate });
  const cancel = useAction(() => api.post(`/requests/${id}/cancel`), { success: 'Request cancelled', invalidate, onSuccess: () => setCancelOpen(false) });
  const reject = useAction((offerId: string) => api.post(`/requests/${id}/offers/${offerId}/reject`), { success: 'Offer declined', invalidate });
  const accept = useAction(
    (offerId: string) => api.post<{ agreement: { id: string } }>(`/requests/${id}/offers/${offerId}/accept`),
    { success: 'Offer accepted — your lender has been notified', invalidate: [...invalidate, ['agreements']], onSuccess: (r) => navigate(`/app/agreements/${r.agreement.id}`) },
  );

  if (isLoading) return <PageSkeleton />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;
  const { request: r, offers, agreement } = data;
  const pending = offers.filter((o) => o.status === 'pending');
  const others = offers.filter((o) => o.status !== 'pending');
  const best = pending.length ? Math.min(...pending.map((o) => o.interestRate)) : null;
  const canCancel = ['draft', 'submitted', 'under_review', 'approved'].includes(r.status);

  return (
    <>
      <PageHeader back={<BackLink to="/app/borrow/requests">Cash requests</BackLink>}
        eyebrow={r.reference}
        title={<span className="flex flex-wrap items-center gap-3"><span className="tnum">{money(r.amountPaise)}</span><RequestBadge status={r.status} /></span>}
        description={requestStatus[r.status].hint}
        actions={
          <>
            {r.status === 'draft' && <ButtonLink to={`/app/borrow/requests/new?edit=${r.id}`} variant="secondary" icon={<Pencil className="size-4" />}>Edit</ButtonLink>}
            {r.status === 'draft' && <Button icon={<Send className="size-4" />} loading={submit.isPending} disabled={me?.kycStatus !== 'verified'} onClick={() => submit.mutate(undefined)}>Submit for review</Button>}
            {canCancel && <Button variant="danger" onClick={() => setCancelOpen(true)}>Cancel request</Button>}
            {agreement && <ButtonLink to={`/app/agreements/${agreement.id}`}>View loan agreement <ArrowRight className="size-4" /></ButtonLink>}
          </>
        }
      />

      {r.status === 'draft' && me?.kycStatus !== 'verified' && (
        <Alert tone="brand" title="Complete KYC to submit" className="mb-6" action={<ButtonLink to="/app/kyc" size="sm" icon={<BadgeCheck className="size-4" />}>Start KYC</ButtonLink>}>
          Your draft is saved. Submit it once your identity is verified.
        </Alert>
      )}
      {r.status === 'rejected' && r.reviewNote && <Alert tone="danger" title="Reviewer’s note" className="mb-6">{r.reviewNote}</Alert>}
      {r.status === 'approved' && r.listedUntil && (
        <Alert tone="brand" className="mb-6">Listed to verified lenders until <strong>{date(r.listedUntil)}</strong> ({Math.max(0, daysUntil(r.listedUntil))} days left).</Alert>
      )}

      <Card className="mb-6 px-4 py-5 sm:px-6"><RequestTimeline status={r.status} /></Card>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Lender offers" description={r.status === 'approved' ? 'Offers are sorted by rate. Accepting one closes the others.' : undefined} />
            {offers.length === 0 ? (
              <EmptyState icon={<HandCoins />}
                title={r.status === 'approved' ? 'No offers yet' : 'Offers appear once approved'}
                description={r.status === 'approved' ? 'Verified lenders can see your request now. We’ll notify you as soon as an offer arrives.' : 'After review, your request is listed to verified lenders who can make offers.'} />
            ) : (
              <ul className="space-y-3 px-5 pb-5 sm:px-6">
                {[...pending, ...others].map((o) => (
                  <li key={o.id} className={`rounded-xl border p-4 ${o.status === 'pending' && o.interestRate === best ? 'border-brand-300 bg-brand-50/40' : 'border-ink-200'}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-ink-900">{o.lender.name}</p>
                          <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><BadgeCheck className="size-3.5" />Verified</span>
                          {o.status === 'pending' && o.interestRate === best && pending.length > 1 && <span className="rounded-full bg-brand-600 px-2 py-px text-[10px] font-semibold uppercase tracking-wide text-on-brand">Lowest rate</span>}
                        </div>
                        <p className="mt-0.5 text-xs text-ink-500">{o.lender.completedDeals} funded loan{o.lender.completedDeals === 1 ? '' : 's'} · member since {date(o.lender.memberSince, { month: 'short', year: 'numeric' })}</p>
                      </div>
                      {o.status !== 'pending' && <OfferBadge status={o.status} />}
                    </div>
                    <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                      <div><dt className="text-xs text-ink-500">Interest</dt><dd className="mt-0.5 font-semibold text-ink-900 tnum">{percent(o.interestRate)} p.a.</dd></div>
                      <div><dt className="text-xs text-ink-500">Monthly</dt><dd className="mt-0.5 font-semibold text-ink-900 tnum">{money(o.estimatedInstallmentPaise)}</dd></div>
                      <div><dt className="text-xs text-ink-500">Total repayable</dt><dd className="mt-0.5 font-semibold text-ink-900 tnum">{money(o.estimatedTotalPaise)}</dd></div>
                    </dl>
                    {o.message && <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-600">“{o.message}”</p>}
                    {o.status === 'pending' && r.status === 'approved' && (
                      <div className="mt-4 flex gap-2">
                        <Button size="sm" icon={<Check className="size-4" />} onClick={() => setAccepting(o)}>Review & accept</Button>
                        <Button size="sm" variant="ghost" icon={<X className="size-4" />} loading={reject.isPending && reject.variables === o.id} onClick={() => reject.mutate(o.id)}>Decline</Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card>
          <CardHeader title="Request details" />
          <div className="px-5 pb-5 sm:px-6">
            <DescriptionList items={[
              { label: 'Amount', value: money(r.amountPaise) },
              { label: 'Purpose', value: purpose(r.purpose) },
              { label: 'Repayment period', value: months(r.tenureMonths) },
              { label: 'Max. rate you accept', value: r.maxInterestRate == null ? 'Platform cap' : `${percent(r.maxInterestRate)} p.a.` },
              { label: 'Created', value: date(r.createdAt) },
              { label: 'Submitted', value: date(r.submittedAt) },
              { label: 'Reviewed', value: date(r.reviewedAt) },
            ]} />
            {r.purposeDetails && <p className="mt-4 rounded-xl bg-ink-25 p-3.5 text-sm leading-relaxed text-ink-600 ring-1 ring-ink-100">{r.purposeDetails}</p>}
          </div>
        </Card>
      </div>

      <Modal open={!!accepting} onClose={() => setAccepting(null)} title="Accept this offer?"
        description="This creates a loan agreement and closes all other offers."
        footer={<>
          <Button variant="secondary" onClick={() => setAccepting(null)}>Not yet</Button>
          <Button loading={accept.isPending} onClick={() => accepting && accept.mutate(accepting.id)}>Accept offer</Button>
        </>}>
        {accepting && (
          <>
            <DescriptionList items={[
              { label: 'Lender', value: accepting.lender.name },
              { label: 'Principal', value: money(accepting.amountPaise) },
              { label: 'Interest rate', value: `${percent(accepting.interestRate)} p.a. (reducing balance)` },
              { label: 'Monthly instalment', value: money(accepting.estimatedInstallmentPaise) },
              { label: 'Number of instalments', value: r.tenureMonths },
              { label: 'Total repayable', value: <span className="text-base">{money(accepting.estimatedTotalPaise)}</span> },
            ]} />
            <p className="mt-4 text-xs leading-relaxed text-ink-500">
              After you accept, the lender transfers the principal to your verified bank account. Your repayment schedule starts on the day you confirm receipt; the
              first instalment is due one month later. By accepting you agree to repay according to the schedule. See <Link to="/disclosures" className="underline">disclosures</Link>.
            </p>
          </>
        )}
      </Modal>

      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel this request?" size="sm"
        description={pending.length ? `The ${pending.length} pending offer${pending.length > 1 ? 's' : ''} will be closed.` : 'You can create a new request at any time.'}
        footer={<>
          <Button variant="secondary" onClick={() => setCancelOpen(false)}>Keep request</Button>
          <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate(undefined)}>Cancel request</Button>
        </>}>
        <p className="text-sm text-ink-600">{r.reference} · {money(r.amountPaise)}</p>
      </Modal>
    </>
  );
}
