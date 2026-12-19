import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Check, Copy, MapPin, Phone, X } from 'lucide-react';
import { api, ApiError } from '../../../lib/api';
import { useAction, useCashExchange, useConfig } from '../../../lib/queries';
import { dateTime, money, percent } from '../../../lib/format';
import { cashDirection } from '../../../lib/labels';
import type { CashExchange } from '../../../lib/types';
import { Alert, Button, Card, CardHeader, DescriptionList, ErrorState, Field, Input, Modal, PageHeader, PageSkeleton, Select, Textarea } from '../../../ui';
import { useToast } from '../../../ui/toast';
import { BackLink } from '../shared';
import { CashBadge, ExchangeSteps, exchangeSummary, Money } from './shared';

type Dialog = null | 'decline' | 'cancel' | 'online' | 'reject' | 'dispute';

export default function CashExchangeDetail() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const q = useCashExchange(id);
  const toast = useToast();
  const policy = useConfig().data?.cashPolicy;
  const [dialog, setDialog] = useState<Dialog>(null);
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<'upi' | 'imps' | 'neft'>('upi');
  const [utr, setUtr] = useState('');
  const close = () => { setDialog(null); setReason(''); setUtr(''); };
  const act = useAction(({ path, body }: { path: string; body?: object }) => api.post<{ exchange: CashExchange }>(`/cash/exchanges/${id}/${path}`, body), {
    invalidate: [['cash']], silentFieldErrors: true,
    success: (r) => r.exchange.status === 'completed' ? 'Exchange completed' : 'Updated',
    onSuccess: close,
  });
  if (q.isLoading) return <PageSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const x = q.data!;
  const backTo = x.role === 'giver' || params.get('as') === 'giver' ? '/app/cash/exchanges?as=giver' : '/app/cash/exchanges';
  const giverView = x.role === 'giver';
  const sum = exchangeSummary(x);
  const fields = act.error instanceof ApiError ? act.error.fields : {};
  const copy = async (v: string) => { await navigator.clipboard?.writeText(v); toast('success', 'Copied'); };
  const run = (path: string, body?: object) => act.mutate({ path, body });

  // The one thing this person should do next, in plain words.
  const next = (() => {
    const c = x.can;
    if (c.accept) return { title: 'New request', body: `${x.counterparty.name} wants to ${x.direction === 'cash_out' ? `collect ${money(x.cashPaise)} in cash` : `deposit ${money(x.cashPaise)} in cash`}. Accept only if you can meet${x.preferredTime ? ` (${x.preferredTime})` : ''}.` };
    if (c.reportOnline) return { title: `Send ${money(x.onlinePaise)} online`, body: x.direction === 'cash_out' ? 'Pay only when you are with the cash giver at the meeting point, then record the UTR.' : 'Pay the member’s UPI ID once you have counted their cash, then record the UTR.' };
    if (c.confirmOnline) return { title: 'Check your bank or UPI app', body: `Confirm only once ${money(x.onlinePaise)} with ref ${x.online.ref} shows in your own account.${giverView ? ' Then hand over the cash.' : ''}` };
    if (c.confirmCash) return { title: 'Confirm the cash', body: `Count the cash and confirm once you have ${money(x.cashPaise)} in hand.` };
    if (x.status === 'requested' && x.isOpenRequest) return {
      title: 'Pending: waiting for a cash giver',
      body: `Your request is posted. Verified cash givers near ${x.point.pincode} have been notified, and you’ll get a notification as soon as one accepts. Nothing is paid until then. Requests close after ${policy?.requestTtlHours ?? 24} hours.`,
    };
    if (x.status === 'requested') return { title: 'Waiting for the cash giver', body: 'You’ll be notified when they accept. Requests expire after 24 hours.' };
    if (x.status === 'accepted') return { title: 'Waiting for the other member', body: 'They’ll confirm their side. This page refreshes automatically.' };
    return null;
  })();

  return (
    <>
      <PageHeader back={<BackLink to={backTo}>Cash exchanges</BackLink>} eyebrow={x.reference}
        title={<span className="flex flex-wrap items-center gap-3">{money(x.cashPaise)} · {cashDirection[x.direction].label} <CashBadge status={x.status} /></span>}
        description={x.isOpenRequest
          ? `Open request near ${[x.point.area, x.point.city].filter(Boolean).join(', ')} ${x.point.pincode} · requested ${dateTime(x.createdAt)}`
          : `${x.point.displayName} · ${x.point.area}, ${x.point.city} ${x.point.pincode} · requested ${dateTime(x.createdAt)}`} />

      {x.status === 'disputed' && <Alert tone="danger" title="Disputed" className="mb-5">“{x.closeReason}” — AuraCash support is reviewing this exchange and will contact both of you.</Alert>}
      {x.resolutionNote && <Alert tone="info" title="Resolved by AuraCash support" className="mb-5">{x.resolutionNote}</Alert>}
      {['declined', 'cancelled'].includes(x.status) && x.closeReason && <Alert tone="info" className="mb-5">Reason: {x.closeReason}</Alert>}
      {x.status === 'expired' && <Alert tone="info" className="mb-5">{x.isOpenRequest ? 'No cash giver accepted in time. You can post the request again.' : 'The cash giver didn’t respond in time. Try another cash point.'}</Alert>}

      {next && (
        <Card className="mb-5 border-brand-200 bg-brand-50/50 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="font-semibold text-ink-900">{next.title}</p><p className="mt-0.5 max-w-xl text-sm text-ink-600">{next.body}</p></div>
            <div className="flex flex-wrap gap-2">
              {x.can.accept && <Button loading={act.isPending} onClick={() => run('accept')} icon={<Check className="size-4" />}>Accept</Button>}
              {x.can.decline && <Button variant="secondary" onClick={() => setDialog('decline')}>Decline</Button>}
              {x.can.reportOnline && <Button onClick={() => setDialog('online')}>Record payment</Button>}
              {x.can.confirmOnline && <Button loading={act.isPending} onClick={() => run('online-confirm')} icon={<Check className="size-4" />}>Payment received</Button>}
              {x.can.rejectOnline && <Button variant="ghost" onClick={() => setDialog('reject')} icon={<X className="size-4" />}>Not received</Button>}
              {x.can.confirmCash && <Button variant={x.can.reportOnline ? 'secondary' : 'primary'} loading={act.isPending && act.variables?.path === 'cash-confirm'} onClick={() => run('cash-confirm')} icon={<Check className="size-4" />}>I received the cash</Button>}
            </div>
          </div>
        </Card>
      )}

      {x.status !== 'requested' && !['declined', 'cancelled', 'expired'].includes(x.status) && <div className="mb-5"><ExchangeSteps x={x} /></div>}

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader title="Amounts" />
          <div className="border-t border-ink-100 px-5 sm:px-6">
            <DescriptionList items={[
              ...(x.isOpenRequest ? [
                { label: x.direction === 'cash_out' ? 'You get in cash' : 'You hand over in cash', value: <Money kind="cash">{money(x.cashPaise)}</Money> },
                { label: 'Cash giver fee', value: `Set by the giver who accepts, at most ${policy?.maxFeePercent ?? 3}%` },
              ] : [
                { label: 'You give', value: <Money kind={sum.give.kind}>{money(sum.give.paise)}</Money> },
                { label: 'You get', value: <Money kind={sum.get.kind}>{money(sum.get.paise)}</Money> },
                { label: `Cash giver fee (${percent(x.feeRate)})`, value: money(x.feePaise) },
              ]),
              ...(x.online.ref ? [{ label: 'Online payment', value: `${x.online.method?.toUpperCase()} · ${x.online.ref}` }] : []),
              ...(x.preferredTime ? [{ label: 'Preferred time', value: x.preferredTime }] : []),
              ...(x.completedAt ? [{ label: 'Completed', value: dateTime(x.completedAt) }] : []),
            ]} />
            {x.note && <p className="border-t border-ink-100 py-3 text-sm text-ink-600">“{x.note}”</p>}
          </div>
        </Card>
        <Card>
          <CardHeader title={giverView ? 'Member' : 'Cash giver'} description={x.meetingPoint ? 'Shared because the request is accepted.' : x.isOpenRequest ? 'Not matched yet. You’ll see who accepted, their phone and meeting point here.' : 'Contact details are shared once the cash giver accepts.'} />
          <div className="space-y-3 border-t border-ink-100 px-5 py-4 text-sm sm:px-6">
            <p className="font-medium text-ink-900">{x.counterparty.name}</p>
            {x.counterparty.phone && <a href={`tel:${x.counterparty.phone}`} className="flex items-center gap-2 text-brand-700 hover:underline"><Phone className="size-4" />{x.counterparty.phone}</a>}
            {x.meetingPoint && <p className="flex items-start gap-2 text-ink-700"><MapPin className="mt-0.5 size-4 shrink-0 text-ink-400" />{x.meetingPoint}</p>}
            {x.payTo && x.iPayOnline && (
              <div className="rounded-xl bg-ink-25 p-3 ring-1 ring-ink-200">
                <p className="text-xs text-ink-500">Pay {money(x.onlinePaise)} to</p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-[13px] font-semibold text-ink-900">{x.payTo}</span>
                  <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => copy(x.payTo!)}>Copy</Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {(x.can.cancel || x.can.dispute) && (
        <div className="mt-6 flex flex-wrap gap-2">
          {x.can.cancel && <Button variant="ghost" size="sm" onClick={() => setDialog('cancel')}>Cancel exchange</Button>}
          {x.can.dispute && <Button variant="danger" size="sm" icon={<AlertTriangle className="size-4" />} onClick={() => setDialog('dispute')}>Report a problem</Button>}
        </div>
      )}

      <Modal open={dialog === 'online'} onClose={close} size="sm" title="Record your online payment"
        description={`Send ${money(x.onlinePaise)} to ${x.payTo ?? 'the other member'}, then enter the reference from your UPI or bank app.`}
        footer={<><Button variant="secondary" onClick={close}>Cancel</Button><Button loading={act.isPending} disabled={utr.trim().length < 6} onClick={() => run('online-sent', { method, externalRef: utr.trim() })}>Record payment</Button></>}>
        <div className="space-y-4">
          <Field label="Paid by" htmlFor="m"><Select id="m" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}><option value="upi">UPI</option><option value="imps">IMPS</option><option value="neft">NEFT</option></Select></Field>
          <Field label="UTR / UPI reference" htmlFor="utr" error={fields.externalRef} hint="12-digit UPI ref or bank UTR, shown on your payment receipt.">
            <Input id="utr" autoComplete="off" value={utr} onChange={(e) => setUtr(e.target.value.replace(/\s/g, ''))} invalid={!!fields.externalRef} />
          </Field>
        </div>
      </Modal>

      <Modal open={dialog === 'decline' || dialog === 'cancel' || dialog === 'reject' || dialog === 'dispute'} onClose={close} size="sm"
        title={{ decline: 'Decline this request?', cancel: 'Cancel this exchange?', reject: 'Payment not received?', dispute: 'Report a problem' }[dialog as 'decline'] ?? ''}
        description={{
          decline: 'The member will be told, with your reason.',
          cancel: 'Only possible before any money has moved.',
          reject: `The payer will be asked to check and record ${money(x.onlinePaise)} again.`,
          dispute: 'AuraCash support will review this exchange with both of you. Use this if money moved but the other side didn’t hold up their end.',
        }[dialog as 'decline']}
        footer={<>
          <Button variant="secondary" onClick={close}>Back</Button>
          <Button variant={dialog === 'reject' ? 'primary' : 'danger'} loading={act.isPending} disabled={dialog !== 'cancel' && reason.trim().length < 3}
            onClick={() => run({ decline: 'decline', cancel: 'cancel', reject: 'online-reject', dispute: 'dispute' }[dialog as 'decline'], { reason: reason.trim() || undefined })}>
            {{ decline: 'Decline', cancel: 'Cancel exchange', reject: 'Mark not received', dispute: 'Report problem' }[dialog as 'decline']}
          </Button>
        </>}>
        <Field label={dialog === 'cancel' ? 'Reason' : 'What happened?'} htmlFor="why" optional={dialog === 'cancel'} error={fields.reason} hint="Shared with the other member.">
          <Textarea id="why" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Modal>
    </>
  );
}
