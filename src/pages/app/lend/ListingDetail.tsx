import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { BadgeCheck, Briefcase, Calendar, MapPin, Send } from 'lucide-react';
import { api, ApiError } from '../../../lib/api';
import { useAction, useConfig, useListing, usePurposeLabel } from '../../../lib/queries';
import { date, daysUntil, estimateInstallment, money, months, percent } from '../../../lib/format';
import { occupationLabel } from '../../../lib/labels';
import { Alert, Avatar, Button, Card, CardHeader, DescriptionList, ErrorState, Field, Input, PageHeader, PageSkeleton, Textarea } from '../../../ui';
import { BackLink, OfferBadge } from '../shared';
import { LenderGate } from './LenderGate';

export default function ListingDetail() {
  return <LenderGate><Body /></LenderGate>;
}

function Body() {
  const { id = '' } = useParams();
  const { data: l, isLoading, error, refetch } = useListing(id);
  const policy = useConfig().data?.policy;
  const purpose = usePurposeLabel();
  const [rate, setRate] = useState('');
  const [message, setMessage] = useState('');
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});

  const offer = useAction(
    async () => {
      setFieldErr({});
      try { return await api.post(`/lender/marketplace/${id}/offers`, { interestRate: Number(rate), message }); }
      catch (e) { if (e instanceof ApiError) setFieldErr(e.fields); throw e; }
    },
    { success: 'Offer sent to the borrower', invalidate: [['marketplace'], ['offers']], onSuccess: () => { setRate(''); setMessage(''); } },
  );
  const withdraw = useAction((offerId: string) => api.post(`/lender/offers/${offerId}/withdraw`), { success: 'Offer withdrawn', invalidate: [['marketplace'], ['offers']] });

  if (isLoading) return <PageSkeleton />;
  if (error || !l) return <ErrorState error={error} onRetry={() => refetch()} />;

  const cap = Math.min(policy?.maxInterestRate ?? 100, l.maxInterestRate ?? Infinity);
  const r = Number(rate);
  const rateValid = rate !== '' && r >= 0 && r <= cap;
  const emi = rateValid ? estimateInstallment(l.amountPaise, r, l.tenureMonths) : null;
  const total = emi ? emi * l.tenureMonths : null;
  const open = l.status === 'approved';
  const hasPending = l.myOffer?.status === 'pending';

  return (
    <>
      <PageHeader back={<BackLink to="/app/lend/marketplace">Marketplace</BackLink>} eyebrow={l.reference}
        title={<span className="tnum">{money(l.amountPaise)} <span className="text-ink-400 font-normal">for</span> {purpose(l.purpose).toLowerCase()}</span>}
        description={`${months(l.tenureMonths)} · ${l.listedUntil && open ? `listing closes ${date(l.listedUntil)} (${Math.max(0, daysUntil(l.listedUntil))} days)` : 'listing closed'}`} />

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Borrower" />
            <div className="px-5 pb-5 sm:px-6">
              <div className="flex items-center gap-4">
                <Avatar name={l.borrower.name} size="lg" />
                <div>
                  <p className="flex items-center gap-1.5 font-semibold text-ink-900">{l.borrower.name}<BadgeCheck className="size-4 text-emerald-600" aria-label="KYC verified" /></p>
                  <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-ink-500">
                    <span className="flex items-center gap-1"><MapPin className="size-3.5" />{l.borrower.city}, {l.borrower.state}</span>
                    <span className="flex items-center gap-1"><Briefcase className="size-3.5" />{occupationLabel[l.borrower.occupation] ?? l.borrower.occupation}</span>
                    <span className="flex items-center gap-1"><Calendar className="size-3.5" />Since {date(l.borrower.memberSince, { month: 'short', year: 'numeric' })}</span>
                  </p>
                </div>
              </div>
              <DescriptionList className="mt-4" items={[
                { label: 'Declared monthly income', value: money(l.borrower.monthlyIncomePaise) },
                { label: 'Request vs. monthly income', value: l.borrower.monthlyIncomePaise ? `${(l.amountPaise / l.borrower.monthlyIncomePaise).toFixed(1)}×` : '—' },
                { label: 'Loans fully repaid on AuraCash', value: l.borrower.loansRepaid },
                { label: 'Active loans on AuraCash', value: l.borrower.activeLoans },
              ]} />
              <p className="mt-3 text-xs text-ink-400">Income is self-declared during KYC. Identity (PAN), address and bank account have been verified.</p>
            </div>
          </Card>
          <Card>
            <CardHeader title="About this request" />
            <div className="px-5 pb-5 sm:px-6">
              {l.purposeDetails ? <p className="text-sm leading-relaxed text-ink-700">{l.purposeDetails}</p> : <p className="text-sm text-ink-400">The borrower didn’t add a description.</p>}
              <DescriptionList className="mt-4" items={[
                { label: 'Amount', value: money(l.amountPaise) },
                { label: 'Repayment period', value: months(l.tenureMonths) },
                { label: 'Highest rate accepted', value: l.maxInterestRate != null ? `${percent(l.maxInterestRate)} p.a.` : `Platform cap (${percent(policy?.maxInterestRate)})` },
                { label: 'Competing offers', value: l.pendingOfferCount },
              ]} />
            </div>
          </Card>
        </div>

        <Card className="lg:sticky lg:top-24 lg:self-start">
          <CardHeader title={hasPending ? 'Your offer' : 'Make an offer'} description={hasPending ? undefined : 'You fund the full amount if the borrower accepts.'}
            action={l.myOffer && <OfferBadge status={l.myOffer.status} />} />
          <div className="px-5 pb-6 sm:px-6">
            {hasPending ? (
              <>
                <DescriptionList items={[
                  { label: 'Your rate', value: `${percent(l.myOffer!.interestRate)} p.a.` },
                  { label: 'Monthly instalment', value: money(estimateInstallment(l.amountPaise, l.myOffer!.interestRate, l.tenureMonths)) },
                ]} />
                <p className="mt-3 text-sm text-ink-500">We’ll notify you when the borrower responds. Withdraw to change your rate.</p>
                <Button variant="danger" className="mt-4 w-full" loading={withdraw.isPending} onClick={() => withdraw.mutate(l.myOffer!.id)}>Withdraw offer</Button>
              </>
            ) : !open ? (
              <Alert tone="info">This listing is no longer accepting offers.</Alert>
            ) : (
              <form onSubmit={(e) => { e.preventDefault(); offer.mutate(undefined); }} className="space-y-4">
                <Field label="Annual interest rate" htmlFor="rate" error={fieldErr.interestRate ?? (rate !== '' && !rateValid ? `Enter a rate between 0% and ${cap}%.` : undefined)}
                  hint={`Up to ${cap}% p.a.`}>
                  <Input id="rate" inputMode="decimal" suffix="% p.a." value={rate} autoFocus className="text-lg font-semibold tnum"
                    onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} invalid={rate !== '' && !rateValid} />
                </Field>
                <Field label="Note to borrower" htmlFor="msg" optional hint={`${message.length}/300`}>
                  <Textarea id="msg" maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} className="min-h-20" placeholder="Optional — introduce yourself or explain your terms." />
                </Field>
                <div className="rounded-xl bg-ink-25 p-4 ring-1 ring-ink-100">
                  <DescriptionList items={[
                    { label: 'You lend', value: money(l.amountPaise) },
                    { label: 'Borrower pays monthly', value: emi ? money(emi) : '—' },
                    { label: 'Approx. total you receive', value: total ? money(total) : '—' },
                    { label: 'Approx. interest', value: total ? <span className="text-emerald-700">{money(total - l.amountPaise)}</span> : '—' },
                  ]} />
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={!rateValid} loading={offer.isPending} icon={<Send className="size-4" />}>Send offer</Button>
                <p className="text-xs leading-relaxed text-ink-500">If accepted, you’ll transfer {money(l.amountPaise)} to the borrower’s verified bank account. Your capital is at risk.</p>
              </form>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
