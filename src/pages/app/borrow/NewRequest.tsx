import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { Info, Send } from 'lucide-react';
import { api, ApiError } from '../../../lib/api';
import { useAction, useConfig, useMe, useRequest } from '../../../lib/queries';
import type { CashRequest } from '../../../lib/types';
import { estimateInstallment, money, rupees } from '../../../lib/format';
import { Alert, Button, ButtonLink, Card, Field, Input, PageHeader, PageSkeleton, Select, Textarea } from '../../../ui';
import { BackLink, KycNotice } from '../shared';

export default function NewRequest() {
  const [params] = useSearchParams();
  const editId = params.get('edit');
  const { data: cfg, isLoading } = useConfig();
  const { data: me } = useMe();
  const existing = useRequest(editId ?? '');
  const navigate = useNavigate();
  const policy = cfg?.policy;

  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [details, setDetails] = useState('');
  const [tenure, setTenure] = useState<number | null>(null);
  const [maxRate, setMaxRate] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [kycBlock, setKycBlock] = useState(false);

  useEffect(() => {
    const r = existing.data?.request;
    if (editId && r) {
      setAmount(String(r.amountPaise / 100)); setPurpose(r.purpose); setDetails(r.purposeDetails);
      setTenure(r.tenureMonths); setMaxRate(r.maxInterestRate == null ? '' : String(r.maxInterestRate));
    }
  }, [editId, existing.data]);

  const amt = Number(amount.replace(/,/g, '')) || 0;
  const verified = me?.kycStatus === 'verified';
  const payload = () => ({
    amount: amt, purpose, purposeDetails: details, tenureMonths: tenure ?? 0,
    maxInterestRate: maxRate === '' ? null : Number(maxRate),
  });

  const save = useAction(
    async (submit: boolean) => {
      setFields({});
      try {
        if (editId) {
          const r = await api.patch<{ request: CashRequest }>(`/requests/${editId}`, payload());
          if (submit) return (await api.post<{ request: CashRequest }>(`/requests/${editId}/submit`)).request;
          return r.request;
        }
        return (await api.post<{ request: CashRequest }>('/requests', { ...payload(), submit })).request;
      } catch (e) {
        if (e instanceof ApiError) setFields(e.fields);
        throw e;
      }
    },
    {
      success: (r) => (r.status === 'draft' ? 'Draft saved' : 'Request submitted for review'),
      invalidate: [['requests']],
      onSuccess: (r) => navigate(`/app/borrow/requests/${r.id}`, { replace: true }),
    },
  );

  const examples = useMemo(() => {
    if (!tenure || !amt || !policy) return [];
    const top = maxRate !== '' ? Math.min(Number(maxRate), policy.maxInterestRate) : policy.maxInterestRate;
    const rates = Array.from(new Set([Math.min(12, top), Math.min(18, top), top])).filter((r) => r >= 0);
    return rates.map((r) => ({ rate: r, emi: estimateInstallment(amt * 100, r, tenure) }));
  }, [amt, tenure, maxRate, policy]);

  if (isLoading || !policy || (!!editId && existing.isLoading)) return <PageSkeleton />;
  const amountError = fields.amount ?? (amt && (amt < policy.minAmount || amt > policy.maxAmount) ? `Enter between ${rupees(policy.minAmount)} and ${rupees(policy.maxAmount)}.` : undefined);
  const quick = [5000, 10000, 25000, 50000].filter((q) => q >= policy.minAmount && q <= policy.maxAmount);
  // Buttons stay clickable; a click shows what is still missing instead of a dead button.
  const attempt = (submit: boolean) => {
    const missing: Record<string, string> = {};
    if (!amt) missing.amount = 'Enter how much you need.';
    else if (amt < policy.minAmount || amt > policy.maxAmount) missing.amount = `Enter between ${rupees(policy.minAmount)} and ${rupees(policy.maxAmount)}.`;
    if (!purpose) missing.purpose = 'Choose a purpose.';
    if (!tenure) missing.tenureMonths = 'Choose a repayment period.';
    setFields(missing);
    if (Object.keys(missing).length) {
      document.getElementById(missing.amount ? 'amount' : missing.purpose ? 'purpose' : 'tenure')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (submit && !verified) {
      setKycBlock(true);
      return;
    }
    save.mutate(submit);
  };

  return (
    <>
      <PageHeader back={<BackLink to="/app/borrow/requests">Cash requests</BackLink>} title={editId ? 'Edit draft request' : 'Request cash'}
        description="Tell verified lenders what you need. Our team reviews every request before it’s listed." />
      <KycNotice status={me!.kycStatus} action="submit a request — you can still save a draft now" />

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card className="p-5 sm:p-7">
          <form className="space-y-7" noValidate onSubmit={(e) => { e.preventDefault(); attempt(true); }}>
            <Field label="How much do you need?" htmlFor="amount" error={amountError}
              hint={`Between ${rupees(policy.minAmount)} and ${rupees(policy.maxAmount)}`}>
              <Input id="amount" inputMode="numeric" prefix="₹" placeholder="0" className="h-14 text-xl font-semibold tnum" invalid={!!amountError}
                value={amount ? Number(amount).toLocaleString('en-IN') : ''} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, '').slice(0, 9))} />
              <div className="mt-2.5 flex flex-wrap gap-2">
                {quick.map((q) => (
                  <button type="button" key={q} onClick={() => setAmount(String(q))}
                    className={clsx('rounded-lg border px-3 py-1 text-xs font-medium tnum transition-colors', amt === q ? 'border-brand-300 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600 hover:border-ink-300')}>
                    {rupees(q)}
                  </button>
                ))}
              </div>
            </Field>

            <Field label="Purpose" htmlFor="purpose" error={fields.purpose}>
              <Select id="purpose" value={purpose} onChange={(e) => { setPurpose(e.target.value); setFields(({ purpose: _p, ...f }) => f); }} invalid={!!fields.purpose}>
                <option value="" disabled>Select a purpose</option>
                {policy.purposes.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </Select>
            </Field>

            <Field label="Tell lenders a little more" htmlFor="details" optional error={fields.purposeDetails}
              hint={`${details.length}/500 · Don’t include phone numbers, addresses or account details.`}>
              <Textarea id="details" maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="e.g. Hospital bill for my father’s procedure; I’m salaried and paid on the 1st." />
            </Field>

            <fieldset id="tenure">
              <legend className="mb-1.5 text-[13px] font-medium text-ink-700">Repayment period</legend>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {policy.tenureOptions.map((t) => (
                  <button type="button" key={t} onClick={() => { setTenure(t); setFields(({ tenureMonths: _t, ...f }) => f); }} aria-pressed={tenure === t}
                    className={clsx('rounded-xl border py-2.5 text-sm font-medium transition-all', tenure === t ? 'border-brand-500 bg-brand-50 text-brand-800 ring-2 ring-brand-100' : 'border-ink-200 text-ink-700 hover:border-ink-300')}>
                    {t} {t === 1 ? 'month' : 'months'}
                  </button>
                ))}
              </div>
              {fields.tenureMonths && <p className="mt-1.5 text-xs text-red-600">{fields.tenureMonths}</p>}
            </fieldset>

            <Field label="Highest interest rate you’d accept" htmlFor="rate" optional error={fields.maxInterestRate}
              hint={`Lenders can’t offer above this. Platform cap is ${policy.maxInterestRate}% p.a.`}>
              <Input id="rate" inputMode="decimal" suffix="% p.a." placeholder={String(policy.maxInterestRate)} value={maxRate}
                onChange={(e) => setMaxRate(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} />
            </Field>

            {Object.keys(fields).length > 0 && (
              <Alert tone="danger">Please fix: {Object.values(fields).join(' ')}</Alert>
            )}
            {kycBlock && !verified && (
              <Alert tone="warning" title={me!.kycStatus === 'pending' ? 'Your KYC is still under review' : 'Verify your identity to submit'}
                action={me!.kycStatus !== 'pending' ? <ButtonLink to="/app/kyc" size="sm">Complete KYC</ButtonLink> : undefined}>
                You can submit once your KYC is verified. Save it as a draft now and submit it then.
              </Alert>
            )}
            <div className="flex flex-col-reverse gap-2 border-t border-ink-100 pt-6 sm:flex-row sm:justify-end">
              <Button variant="secondary" loading={save.isPending && save.variables === false} onClick={() => attempt(false)}>Save as draft</Button>
              <Button type="submit" loading={save.isPending && save.variables === true} icon={<Send className="size-4" />}>Submit for review</Button>
            </div>
          </form>
        </Card>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card className="overflow-hidden">
            <div data-theme="dark" className="panel-strong px-6 py-5 text-white">
              <p className="text-xs text-ink-400">You’re requesting</p>
              <p className="mt-1 font-display text-3xl font-semibold tnum">{amt ? money(amt * 100) : '₹0'}</p>
              <p className="mt-1 text-sm text-ink-400">{tenure ? `over ${tenure} month${tenure > 1 ? 's' : ''}` : 'Choose a repayment period'}</p>
            </div>
            <div className="p-6">
              <p className="text-[13px] font-medium text-ink-700">Estimated monthly instalment</p>
              {examples.length ? (
                <ul className="mt-3 space-y-2">
                  {examples.map((e) => (
                    <li key={e.rate} className="flex items-center justify-between text-sm">
                      <span className="text-ink-500">at {e.rate}% p.a.</span>
                      <span className="font-semibold text-ink-900 tnum">{money(e.emi)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-sm text-ink-400">Enter an amount and period to see estimates.</p>}
              <p className="mt-4 flex gap-2 text-xs leading-relaxed text-ink-500"><Info className="mt-0.5 size-3.5 shrink-0" />Estimates only. Lenders set their own rate; you’ll see the exact instalment for each offer before accepting.</p>
            </div>
          </Card>
          <Card className="p-6 text-sm text-ink-600">
            <p className="font-medium text-ink-900">What happens next</p>
            <ol className="mt-3 space-y-2.5">
              <li><span className="font-medium text-ink-800">1.</span> Our team reviews your request.</li>
              <li><span className="font-medium text-ink-800">2.</span> Approved requests are listed to verified lenders for {policy.listingDays} days.</li>
              <li><span className="font-medium text-ink-800">3.</span> Compare offers and accept the one you prefer.</li>
              <li><span className="font-medium text-ink-800">4.</span> The lender transfers funds to your verified bank account.</li>
            </ol>
          </Card>
        </aside>
      </div>
    </>
  );
}
