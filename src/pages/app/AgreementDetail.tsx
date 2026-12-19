import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Copy, Hourglass, Mail, Phone } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAction, useAgreement, usePurposeLabel, type AgreementDetail as Detail } from '../../lib/queries';
import { date, dateTime, money, months, percent } from '../../lib/format';
import { paymentMethods } from '../../lib/labels';
import { useToast } from '../../ui/toast';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, Field, Input, Modal, PageHeader, PageSkeleton, ProgressBar, Select } from '../../ui';
import { AgreementBadge, BackLink, TxBadge } from './shared';
import { TxActions } from './TxActions';

function CopyRow({ label, value }: { label: string; value: string }) {
  const toast = useToast();
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <span className="text-ink-500">{label}</span>
      <button type="button" onClick={() => navigator.clipboard?.writeText(value).then(() => toast('info', `${label} copied`))}
        className="inline-flex items-center gap-1.5 font-mono font-medium text-ink-900 hover:text-brand-700">{value}<Copy className="size-3.5 text-ink-400" /></button>
    </div>
  );
}

function PayoutAccount({ account, title }: { account: NonNullable<Detail['counterparty']['payoutAccount']>; title: string }) {
  return (
    <div className="rounded-xl bg-ink-25 px-4 py-1.5 ring-1 ring-ink-100">
      <p className="pt-2.5 text-xs font-medium uppercase tracking-wider text-ink-400">{title}</p>
      <div className="divide-y divide-ink-100">
        <CopyRow label="Account holder" value={account.holder} />
        <CopyRow label="Account number" value={account.accountNumber} />
        <CopyRow label="IFSC" value={account.ifsc} />
      </div>
    </div>
  );
}

function PaymentForm({ endpoint, amountPaise, cta, onDone }: { endpoint: string; amountPaise: number; cta: string; onDone?: () => void }) {
  const [method, setMethod] = useState('imps');
  const [ref, setRef] = useState('');
  const [err, setErr] = useState<string>();
  const record = useAction(
    async () => { setErr(undefined); try { return await api.post(endpoint, { method, externalRef: ref.trim() }); } catch (e) { if (e instanceof ApiError) setErr(e.fields.externalRef); throw e; } },
    { success: 'Payment recorded — waiting for confirmation', invalidate: [['agreements'], ['transactions']], onSuccess: () => { setRef(''); onDone?.(); } },
  );
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); record.mutate(undefined); }}>
      <div className="grid gap-3 sm:grid-cols-[0.8fr_1.2fr]">
        <Field label="Paid via" htmlFor="method">
          <Select id="method" value={method} onChange={(e) => setMethod(e.target.value)}>
            {paymentMethods.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </Select>
        </Field>
        <Field label={method === 'upi' ? 'UPI transaction ID' : 'UTR number'} htmlFor="ref" error={err}>
          <Input id="ref" value={ref} onChange={(e) => setRef(e.target.value.replace(/[^A-Za-z0-9-]/g, ''))} placeholder="From your bank app" className="font-mono" invalid={!!err} />
        </Field>
      </div>
      <Button type="submit" className="w-full" disabled={ref.trim().length < 6} loading={record.isPending}>{cta} · {money(amountPaise)}</Button>
      <p className="text-xs text-ink-500">Only record a payment after you’ve made the transfer. The recipient confirms once it reaches their account.</p>
    </form>
  );
}

function ActionPanel({ d }: { d: Detail }) {
  const { agreement: a, role, counterparty: cp, transactions } = d;
  const pendingDisb = transactions.find((t) => t.type === 'disbursement' && t.status === 'pending_confirmation');
  const toConfirm = transactions.filter((t) => t.awaitingMyConfirmation);
  const nextDue = d.installments.find((i) => i.status !== 'paid');

  if (a.status === 'awaiting_disbursement') {
    if (role === 'lender') {
      return pendingDisb ? (
        <Alert tone="info" title="Waiting for the borrower to confirm receipt">You recorded {money(pendingDisb.amountPaise)} (ref {pendingDisb.externalRef}). The loan becomes active once confirmed.</Alert>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-ink-600">Transfer <strong className="text-ink-900 tnum">{money(a.principalPaise)}</strong> to the borrower’s verified account, then record the transfer reference.</p>
          {cp.payoutAccount && <PayoutAccount account={cp.payoutAccount} title="Borrower’s verified bank account" />}
          <PaymentForm endpoint={`/agreements/${a.id}/disbursement`} amountPaise={a.principalPaise} cta="Record disbursement" />
        </div>
      );
    }
    return pendingDisb ? (
      <div className="space-y-4">
        <Alert tone="warning" title="Did you receive the funds?">Your lender reports sending <strong>{money(pendingDisb.amountPaise)}</strong> via {pendingDisb.paymentMethod.toUpperCase()} (ref {pendingDisb.externalRef}) on {dateTime(pendingDisb.createdAt)}. Confirm only once it’s in your account.</Alert>
        <TxActions tx={pendingDisb} size="md" />
      </div>
    ) : (
      <div className="flex gap-3 text-sm text-ink-600"><Hourglass className="mt-0.5 size-4 shrink-0 text-amber-600" />Waiting for {cp.name} to transfer {money(a.principalPaise)} to your verified bank account. You’ll be notified to confirm receipt.</div>
    );
  }

  if (a.status === 'active') {
    if (toConfirm.length) {
      return (
        <div className="space-y-3">
          {toConfirm.map((t) => (
            <div key={t.id} className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
              <p className="text-sm text-ink-800">{t.type === 'repayment' ? `Instalment ${t.installmentSeq}` : 'Disbursement'}: <strong className="tnum">{money(t.amountPaise)}</strong> via {t.paymentMethod.toUpperCase()} · ref <span className="font-mono">{t.externalRef}</span></p>
              <div className="mt-3"><TxActions tx={t} /></div>
            </div>
          ))}
        </div>
      );
    }
    if (role === 'borrower' && nextDue) {
      if (nextDue.status === 'payment_reported') return <Alert tone="info" title="Payment awaiting confirmation">Your lender will confirm instalment {nextDue.seq} once it arrives.</Alert>;
      return (
        <div className="space-y-4">
          <p className="text-sm text-ink-600">Instalment {nextDue.seq} of {a.tenureMonths}: <strong className="text-ink-900 tnum">{money(nextDue.amountPaise)}</strong> {nextDue.overdue ? <span className="font-medium text-red-600">was due {date(nextDue.dueDate)}</span> : <>due {date(nextDue.dueDate)}</>}</p>
          {cp.payoutAccount && <PayoutAccount account={cp.payoutAccount} title="Lender’s verified bank account" />}
          <PaymentForm endpoint={`/agreements/${a.id}/installments/${nextDue.seq}/payment`} amountPaise={nextDue.amountPaise} cta="Record repayment" />
        </div>
      );
    }
    return <p className="text-sm text-ink-600">{nextDue ? `Next instalment of ${money(nextDue.amountPaise)} is due ${date(nextDue.dueDate)}. You’ll be notified when the borrower records it.` : 'All instalments are settled.'}</p>;
  }
  if (a.status === 'completed') return <Alert tone="success" title="Fully repaid">Every instalment has been confirmed. This agreement is closed.</Alert>;
  return <Alert tone="info">This agreement was cancelled before any money moved.</Alert>;
}

export default function AgreementDetail() {
  const { id = '' } = useParams();
  const { data: d, isLoading, error, refetch } = useAgreement(id);
  const purpose = usePurposeLabel();
  const [cancelOpen, setCancelOpen] = useState(false);
  const cancel = useAction(() => api.post(`/agreements/${id}/cancel`), { success: 'Agreement cancelled', invalidate: [['agreements'], ['requests'], ['offers']], onSuccess: () => setCancelOpen(false) });
  if (isLoading) return <PageSkeleton />;
  if (error || !d) return <ErrorState error={error} onRetry={() => refetch()} />;
  const { agreement: a, role, counterparty: cp } = d;
  const repaid = d.installments.filter((i) => i.status === 'paid').reduce((s, i) => s + i.amountPaise, 0);
  const schedule = d.installments.length ? d.installments : (d.projectedSchedule ?? []).map((p) => ({ ...p, id: String(p.seq), dueDate: null, status: 'projected', overdue: false, paidAt: null }));
  const canCancel = a.status === 'awaiting_disbursement' && !d.transactions.some((t) => t.status !== 'rejected');

  return (
    <>
      <PageHeader back={<BackLink to={role === 'lender' ? '/app/lend/agreements' : '/app/borrow/loans'}>{role === 'lender' ? 'Lending agreements' : 'My loans'}</BackLink>}
        eyebrow={`${a.reference} · You are the ${role}`}
        title={<span className="flex flex-wrap items-center gap-3"><span className="tnum">{money(a.principalPaise)}</span><AgreementBadge status={a.status} /></span>}
        description={`${purpose(d.request.purpose)} · ${role === 'lender' ? 'lent to' : 'borrowed from'} ${cp.name} · agreed ${date(a.createdAt)}`}
        actions={canCancel && <Button variant="danger" onClick={() => setCancelOpen(true)}>Cancel agreement</Button>} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { k: 'Interest rate', v: `${percent(a.interestRate)} p.a.` },
          { k: 'Monthly instalment', v: money(a.installmentPaise) },
          { k: 'Tenure', v: months(a.tenureMonths) },
          { k: 'Total repayable', v: money(a.totalRepayablePaise) },
        ].map((s) => (
          <Card as="div" key={s.k} className="p-4"><p className="text-xs text-ink-500">{s.k}</p><p className="mt-1 text-lg font-semibold text-ink-900 tnum">{s.v}</p></Card>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Next step" />
            <div className="px-5 pb-6 sm:px-6"><ActionPanel d={d} /></div>
          </Card>

          <Card>
            <CardHeader title="Repayment schedule" description={d.installments.length ? `Started ${date(a.disbursedAt)}` : 'Projected — due dates are set when the borrower confirms receipt of funds.'} />
            {a.status !== 'awaiting_disbursement' && a.status !== 'cancelled' && (
              <div className="px-5 pb-4 sm:px-6">
                <div className="mb-1.5 flex justify-between text-xs text-ink-500"><span>Repaid</span><span className="tnum">{money(repaid)} of {money(a.totalRepayablePaise)}</span></div>
                <ProgressBar value={repaid} max={a.totalRepayablePaise} label="Repayment progress" />
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-ink-100 bg-ink-25 text-left text-xs text-ink-500">
                    <th className="px-5 py-2.5 font-medium sm:px-6">#</th>
                    <th className="px-3 py-2.5 font-medium">Due date</th>
                    <th className="px-3 py-2.5 text-right font-medium">Principal</th>
                    <th className="px-3 py-2.5 text-right font-medium">Interest</th>
                    <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                    <th className="px-5 py-2.5 text-right font-medium sm:px-6">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100 tnum">
                  {schedule.map((i) => (
                    <tr key={i.id}>
                      <td className="px-5 py-3 text-ink-500 sm:px-6">{i.seq}</td>
                      <td className="px-3 py-3 text-ink-700">{i.dueDate ? date(i.dueDate) : '—'}</td>
                      <td className="px-3 py-3 text-right text-ink-600">{money(i.principalPaise)}</td>
                      <td className="px-3 py-3 text-right text-ink-600">{money(i.interestPaise)}</td>
                      <td className="px-3 py-3 text-right font-medium text-ink-900">{money(i.amountPaise)}</td>
                      <td className="px-5 py-3 text-right sm:px-6">
                        {i.status === 'paid' ? <Badge tone="success">Paid</Badge>
                          : i.status === 'payment_reported' ? <Badge tone="warning">Confirming</Badge>
                          : i.overdue ? <Badge tone="danger">Overdue</Badge>
                          : i.status === 'projected' ? <Badge tone="neutral" dot={false}>Projected</Badge>
                          : <Badge tone="neutral">Scheduled</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title={role === 'lender' ? 'Borrower' : 'Lender'} />
            <div className="space-y-2.5 px-5 pb-5 text-sm sm:px-6">
              <p className="font-semibold text-ink-900">{cp.name}</p>
              {cp.phone && <a href={`tel:${cp.phone}`} className="flex items-center gap-2 text-ink-600 hover:text-brand-700"><Phone className="size-4 text-ink-400" />{cp.phone}</a>}
              {cp.email && <a href={`mailto:${cp.email}`} className="flex items-center gap-2 text-ink-600 hover:text-brand-700"><Mail className="size-4 text-ink-400" />{cp.email}</a>}
              <p className="pt-1 text-xs text-ink-400">Contact details are shared only between the two parties to this agreement.</p>
            </div>
          </Card>
          <Card>
            <CardHeader title="Payments" />
            {d.transactions.length === 0 ? (
              <p className="px-6 pb-6 text-sm text-ink-500">No payments recorded yet.</p>
            ) : (
              <ul className="divide-y divide-ink-100 border-t border-ink-100">
                {d.transactions.map((t) => (
                  <li key={t.id} className="px-5 py-3.5 sm:px-6">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-medium text-ink-900">{t.type === 'disbursement' ? 'Disbursement' : `Instalment ${t.installmentSeq}`}</p>
                      <p className={`text-sm font-semibold tnum ${t.direction === 'in' ? 'text-emerald-700' : 'text-ink-900'}`}>{t.direction === 'in' ? '+' : '−'}{money(t.amountPaise)}</p>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-3 text-xs text-ink-500">
                      <span>{t.paymentMethod.toUpperCase()} · {t.externalRef} · {date(t.createdAt)}</span>
                      <TxBadge status={t.status} />
                    </div>
                    {t.rejectionReason && <p className="mt-1.5 text-xs text-red-600">“{t.rejectionReason}”</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} size="sm" title="Cancel this agreement?"
        description="No money has moved yet. The request will be closed and the other party notified."
        footer={<><Button variant="secondary" onClick={() => setCancelOpen(false)}>Keep agreement</Button><Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate(undefined)}>Cancel agreement</Button></>}>
        <p className="text-sm text-ink-600">{a.reference} · {money(a.principalPaise)}</p>
      </Modal>
    </>
  );
}
