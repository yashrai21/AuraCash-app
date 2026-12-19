import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { api, ApiError } from '../../../lib/api';
import { useAction, useConfig } from '../../../lib/queries';
import { money } from '../../../lib/format';
import { cashDirection } from '../../../lib/labels';
import type { CashDirection, CashExchange } from '../../../lib/types';
import { Alert, Button, Card, Field, Input, PageHeader, Segmented, Textarea } from '../../../ui';
import { KycGate } from './CashGiverGate';
import { DirectionIcon } from './shared';

const PLACE_KEY = 'auracash:cash-request-place';

export default function RequestCash() {
  return (
    <>
      <PageHeader eyebrow="Cash" title="Request cash"
        description="Tell us how much and where. Verified cash givers near you are notified, and the first to accept meets you." />
      <KycGate action="request cash"><RequestForm /></KycGate>
    </>
  );
}

function RequestForm() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const policy = useConfig().data?.cashPolicy;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(PLACE_KEY) ?? '{}'); } catch { return {}; } })();
  const [direction, setDirection] = useState<CashDirection>(params.get('direction') === 'cash_in' ? 'cash_in' : 'cash_out');
  const [amount, setAmount] = useState((params.get('amount') ?? '').replace(/\D/g, ''));
  const [pincode, setPincode] = useState<string>(saved.pincode ?? '');
  const [city, setCity] = useState<string>(saved.city ?? '');
  const [area, setArea] = useState<string>(saved.area ?? '');
  const [upi, setUpi] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');

  const send = useAction(
    () => api.post<{ exchange: CashExchange }>('/cash/exchanges', {
      direction, amount: Number(amount), pincode, city, area, customerUpiId: direction === 'cash_in' ? upi : undefined, preferredTime: time, note,
    }),
    {
      success: 'Request posted. You’ll be notified when a cash giver accepts.',
      invalidate: [['cash']],
      silentFieldErrors: true,
      onSuccess: (r) => {
        localStorage.setItem(PLACE_KEY, JSON.stringify({ pincode, city, area }));
        navigate(`/app/cash/exchanges/${r.exchange.id}`);
      },
    },
  );
  const fields = send.error instanceof ApiError ? send.error.fields : {};
  const n = Number(amount || 0);
  const outOfRange = !!policy && !!amount && (n < policy.minAmount || n > policy.maxAmount);
  const submit = (e: FormEvent) => { e.preventDefault(); send.mutate(undefined); };
  const maxFee = policy ? Math.round(n * policy.maxFeePercent) / 100 : 0;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card className="p-5 sm:p-6">
        <form onSubmit={submit} className="space-y-5">
          <div>
            <span className="mb-1.5 block text-sm font-medium text-ink-800">I want to</span>
            <Segmented value={direction} onChange={setDirection} ariaLabel="Exchange type"
              options={[{ value: 'cash_out', label: 'Get cash' }, { value: 'cash_in', label: 'Deposit cash' }]} />
            <p className="mt-2 flex items-center gap-2 text-sm text-ink-500"><DirectionIcon direction={direction} className="size-7" />{cashDirection[direction].member}.</p>
          </div>

          {send.error && !Object.keys(fields).length && <Alert tone="danger">{(send.error as Error).message}</Alert>}

          <Field label="Cash amount" htmlFor="ramount"
            hint={policy ? `Between ${money(policy.minAmount * 100)} and ${money(policy.maxAmount * 100)}.` : undefined}
            error={fields.amount ?? (outOfRange && policy ? `Enter between ₹${policy.minAmount} and ₹${policy.maxAmount.toLocaleString('en-IN')}.` : undefined)}>
            <Input id="ramount" inputMode="numeric" prefix="₹" required placeholder="800" value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 7))} invalid={outOfRange || !!fields.amount} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Pincode" htmlFor="rpin" error={fields.pincode}>
              <Input id="rpin" inputMode="numeric" required maxLength={6} placeholder="281001" value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))} invalid={!!fields.pincode} />
            </Field>
            <Field label="City" htmlFor="rcity" error={fields.city}>
              <Input id="rcity" required maxLength={60} placeholder="Mathura" value={city} onChange={(e) => setCity(e.target.value)} invalid={!!fields.city} />
            </Field>
          </div>
          <Field label="Area / locality" htmlFor="rarea" optional error={fields.area}>
            <Input id="rarea" maxLength={80} placeholder="e.g. Krishna Nagar" value={area} onChange={(e) => setArea(e.target.value)} />
          </Field>

          {direction === 'cash_in' && (
            <Field label="Your UPI ID" htmlFor="rupi" hint="The cash giver sends the money here. Shared only after one accepts." error={fields.customerUpiId}>
              <Input id="rupi" autoComplete="off" required placeholder="name@okaxis" value={upi} onChange={(e) => setUpi(e.target.value.trim())} invalid={!!fields.customerUpiId} />
            </Field>
          )}
          <Field label="When can you meet?" htmlFor="rtime" optional error={fields.preferredTime}>
            <Input id="rtime" maxLength={100} placeholder="e.g. Today after 6 pm" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <Field label="Note for the cash giver" htmlFor="rnote" optional error={fields.note}>
            <Textarea id="rnote" maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. notes needed in ₹100s." />
          </Field>

          <Button type="submit" size="lg" className="w-full sm:w-auto" loading={send.isPending} disabled={!amount || outOfRange || pincode.length !== 6 || city.trim().length < 2}>
            Post request{n > 0 ? ` for ${money(n * 100)}` : ''}
          </Button>
        </form>
      </Card>

      <div className="space-y-4">
        <Card className="p-5 text-sm text-ink-600">
          <p className="font-semibold text-ink-900">What happens next</p>
          <ol className="mt-3 list-decimal space-y-2 pl-4">
            <li>Your request shows under <Link to="/app/cash/exchanges" className="font-medium text-brand-700">My exchanges</Link> as <b>Waiting for giver</b>.</li>
            <li>Verified cash givers in your area are notified. The first to accept is matched with you.</li>
            <li>You see their meeting point, phone and exact amounts{n > 0 && policy ? ` (fee at most ${money(maxFee * 100)}, ${policy.maxFeePercent}%)` : ''}. You can still cancel before paying.</li>
            <li>Meet, swap, and both of you confirm. It then shows as <b>Completed</b>.</li>
          </ol>
          <p className="mt-3 text-xs text-ink-500">Requests nobody accepts close after {policy?.requestTtlHours ?? 24} hours.</p>
        </Card>
        <Link to={`/app/cash/find?direction=${direction}`} className="flex items-center gap-2 rounded-xl border border-ink-200 bg-surface px-4 py-3 text-sm font-medium text-ink-700 hover:border-brand-300">
          <Search className="size-4 text-ink-400" /> Or choose a cash point yourself
        </Link>
      </div>
    </div>
  );
}
