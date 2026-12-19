import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BadgeCheck, Clock, MapPin, Search, Store } from 'lucide-react';
import { api, ApiError } from '../../../lib/api';
import { useAction, useCashPoints, useConfig, useMe, useMyCashPoint } from '../../../lib/queries';
import { money, percent } from '../../../lib/format';
import { cashDirection } from '../../../lib/labels';
import type { CashDirection, CashExchange, CashPoint } from '../../../lib/types';
import { Alert, Button, ButtonLink, Card, DescriptionList, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Segmented, Skeleton, Textarea } from '../../../ui';
import { KycGate } from './CashGiverGate';
import { DirectionIcon, feeFor, Money } from './shared';

export default function FindCash() {
  return (
    <>
      <PageHeader eyebrow="Cash" title="Find a cash point"
        description="Verified cash givers near you swap physical cash and online money. Search by city, area or pincode." />
      <KycGate action="exchange cash"><FindBody /></KycGate>
    </>
  );
}

function FindBody() {
  const [params] = useSearchParams();
  const [direction, setDirection] = useState<CashDirection>(params.get('direction') === 'cash_in' ? 'cash_in' : 'cash_out');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [amount, setAmount] = useState('');
  const [picked, setPicked] = useState<CashPoint | null>(null);
  const { data, isLoading, isFetching, error, refetch } = useCashPoints({ q: query, direction, amount });
  const { data: me } = useMe();
  const { data: myPoint } = useMyCashPoint();
  const ownPointHidden = !!me?.cashGiverEnabled && !!myPoint?.isActive;
  const otherDirection = direction === 'cash_out' ? 'cash_in' : 'cash_out';

  const search = (e: FormEvent) => { e.preventDefault(); setQuery(q.trim()); };

  return (
    <>
      <Card className="mb-5 p-4">
        <form onSubmit={search} className="grid gap-3 lg:grid-cols-[auto_1fr_180px_auto] lg:items-end">
          <div>
            <span className="mb-1 block text-xs font-medium text-ink-500">I want to</span>
            <Segmented value={direction} onChange={setDirection} ariaLabel="Exchange type"
              options={[{ value: 'cash_out', label: 'Get cash' }, { value: 'cash_in', label: 'Deposit cash' }]} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500" htmlFor="q">City, area or pincode</label>
            <Input id="q" placeholder="e.g. 281004 or Krishna Nagar" value={q} onChange={(e) => setQ(e.target.value)} prefix={<Search className="size-4" />} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500" htmlFor="amt">Amount</label>
            <Input id="amt" inputMode="numeric" prefix="₹" placeholder="Any" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 7))} />
          </div>
          <Button type="submit" loading={isFetching && !isLoading}>Search</Button>
        </form>
        <p className="mt-3 text-xs text-ink-500">
          {direction === 'cash_out'
            ? 'Get cash: you pay the cash giver online (UPI / bank transfer) and they hand you the cash.'
            : 'Deposit cash: you hand the cash giver cash and they send the money to your UPI ID.'}
        </p>
      </Card>

      {ownPointHidden && (
        <Alert tone="info" className="mb-5">
          Your own cash point ({myPoint!.displayName}) is not listed here: you can’t exchange with yourself. To test a request, sign in on another device or browser with a different, KYC-verified account.
        </Alert>
      )}

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44" />)}</div>
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data!.length === 0 ? (
        <Card>
          <EmptyState icon={<Store />} title="No cash points found"
            description={query || amount ? 'Try a nearby pincode, a wider area, or a different amount.' : (ownPointHidden ? 'No other cash givers have opened a cash point yet.' : 'No verified cash givers have opened a cash point yet. Check back soon — or become one yourself.')}
            action={<div className="flex flex-wrap justify-center gap-2">
              <ButtonLink size="sm" to={`/app/cash/request?direction=${direction}${amount ? `&amount=${amount}` : ''}`}>
                Post a request{amount ? ` for ₹${Number(amount).toLocaleString('en-IN')}` : ''} instead
              </ButtonLink>
              <Button size="sm" variant="secondary" onClick={() => setDirection(otherDirection)}>
                Look for {otherDirection === 'cash_out' ? 'getting cash' : 'depositing cash'}
              </Button>
            </div>} />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data!.map((p) => (
            <Card key={p.id} as="article" className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-[15px] font-semibold text-ink-900">{p.displayName}</h3>
                  <p className="mt-0.5 flex items-center gap-1 text-[13px] text-ink-500"><MapPin className="size-3.5" />{p.area}, {p.city} · {p.pincode}</p>
                </div>
                <span className="shrink-0 rounded-lg bg-ink-50 px-2 py-1 text-[13px] font-semibold text-ink-800 ring-1 ring-ink-200 tnum">{p.feeRate === 0 ? 'No fee' : `${percent(p.feeRate)} fee`}</span>
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5 text-xs">
                {p.offersCashOut && <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">Gives cash</span>}
                {p.offersCashIn && <span className="rounded-md bg-brand-50 px-2 py-0.5 font-medium text-brand-800">Takes cash deposits</span>}
                <span className="rounded-md bg-ink-50 px-2 py-0.5 text-ink-600 tnum">{money(p.minPaise)} – {money(p.maxPaise)}</span>
              </div>
              <div className="mt-4 space-y-1 text-[13px] text-ink-600">
                {p.hours && <p className="flex items-center gap-1.5"><Clock className="size-3.5 text-ink-400" />{p.hours}</p>}
                <p className="flex items-center gap-1.5"><BadgeCheck className="size-3.5 text-emerald-600" />{p.giver.name} · KYC verified · {p.completedExchanges} completed</p>
              </div>
              <div className="mt-auto pt-5">
                <Button className="w-full" onClick={() => setPicked(p)}>{direction === 'cash_out' ? 'Request cash' : 'Request deposit'}</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      {picked && <RequestModal point={picked} direction={direction} initialAmount={amount} onClose={() => setPicked(null)} />}
    </>
  );
}

function RequestModal({ point, direction, initialAmount, onClose }: { point: CashPoint; direction: CashDirection; initialAmount: string; onClose: () => void }) {
  const navigate = useNavigate();
  const policy = useConfig().data?.cashPolicy;
  const [amount, setAmount] = useState(initialAmount);
  const [upi, setUpi] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const cash = Number(amount || 0) * 100;
  const fee = feeFor(cash, point.feeRate);
  const online = direction === 'cash_out' ? cash + fee : cash - fee;
  const inRange = cash >= point.minPaise && cash <= point.maxPaise;
  const send = useAction(
    () => api.post<{ exchange: CashExchange }>('/cash/exchanges', {
      pointId: point.id, direction, amount: Number(amount), customerUpiId: direction === 'cash_in' ? upi : undefined, preferredTime: time, note,
    }),
    { success: 'Request sent to the cash giver', invalidate: [['cash']], silentFieldErrors: true, onSuccess: (r) => navigate(`/app/cash/exchanges/${r.exchange.id}`) },
  );
  const fields = send.error instanceof ApiError ? send.error.fields : {};
  const d = cashDirection[direction];
  const summary = useMemo(() => direction === 'cash_out'
    ? [{ label: 'You pay online', value: <Money kind="online">{money(online)}</Money> }, { label: 'You receive in cash', value: <Money kind="cash">{money(cash)}</Money> }]
    : [{ label: 'You hand over in cash', value: <Money kind="cash">{money(cash)}</Money> }, { label: 'You receive online', value: <Money kind="online">{money(online)}</Money> }],
  [direction, online, cash]);

  return (
    <Modal open onClose={onClose} title={`${d.label} at ${point.displayName}`} description={`${point.area}, ${point.city} · ${money(point.minPaise)} – ${money(point.maxPaise)}`}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={send.isPending} disabled={!inRange || online <= 0 || (direction === 'cash_in' && !upi)} onClick={() => send.mutate(undefined)}>Send request</Button>
      </>}>
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-xl bg-ink-25 p-3 ring-1 ring-ink-200">
          <DirectionIcon direction={direction} />
          <p className="text-sm text-ink-600">{d.member}.</p>
        </div>
        {send.error && !Object.keys(fields).length && <Alert tone="danger">{(send.error as Error).message}</Alert>}
        <Field label="Cash amount" htmlFor="amount" error={fields.amount ?? (amount && !inRange ? `Between ${money(point.minPaise)} and ${money(point.maxPaise)} at this cash point.` : undefined)}>
          <Input id="amount" inputMode="numeric" prefix="₹" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 7))} invalid={!!amount && !inRange} />
        </Field>
        {direction === 'cash_in' && (
          <Field label="Your UPI ID" htmlFor="upi" hint="The cash giver sends the money here. Shared only after they accept." error={fields.customerUpiId}>
            <Input id="upi" autoComplete="off" placeholder="name@okaxis" value={upi} onChange={(e) => setUpi(e.target.value.trim())} invalid={!!fields.customerUpiId} />
          </Field>
        )}
        <Field label="When can you come?" htmlFor="time" optional error={fields.preferredTime}>
          <Input id="time" maxLength={100} placeholder="e.g. Today after 6 pm" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <Field label="Note for the cash giver" htmlFor="note" optional error={fields.note}>
          <Textarea id="note" maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything they should know, e.g. notes needed in ₹500s." />
        </Field>
        {cash > 0 && (
          <div className="rounded-xl border border-ink-200 px-4">
            <DescriptionList items={[...summary, { label: `Cash giver fee (${percent(point.feeRate)})`, value: money(fee) }]} />
          </div>
        )}
        <p className="text-xs text-ink-500">
          The cash giver has {policy?.requestTtlHours ?? 24} hours to accept. Their meeting point, phone number and {direction === 'cash_out' ? 'UPI ID' : 'contact'} are shared once they do.
          {direction === 'cash_out' ? ' Only pay when you are with them at the meeting point.' : ' Only hand over cash after the money shows in your own UPI app.'}
        </p>
      </div>
    </Modal>
  );
}
