import { useEffect, useState, type FormEvent } from 'react';
import { MapPin, PauseCircle, PlayCircle } from 'lucide-react';
import { api, ApiError } from '../../../lib/api';
import { useAction, useConfig, useMyCashPoint } from '../../../lib/queries';
import { money } from '../../../lib/format';
import type { CashPoint } from '../../../lib/types';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, Field, Input, PageHeader, PageSkeleton } from '../../../ui';
import { CashGiverGate } from './CashGiverGate';

export default function CashPointSettings() {
  return (
    <>
      <PageHeader eyebrow="Cash" title="My cash point" description="What members see when they search, and the private details they get once you accept." />
      <CashGiverGate><PointForm /></CashGiverGate>
    </>
  );
}

const blank = {
  displayName: '', city: '', area: '', pincode: '', meetingPoint: '', hours: '', offersCashOut: true, offersCashIn: false,
  minAmount: '', maxAmount: '', feePercent: '1', upiId: '', isActive: true,
};

function PointForm() {
  const q = useMyCashPoint();
  const policy = useConfig().data?.cashPolicy;
  const [f, setF] = useState(blank);
  useEffect(() => {
    const p = q.data;
    if (p) {
      setF({
        displayName: p.displayName, city: p.city, area: p.area, pincode: p.pincode, meetingPoint: p.meetingPoint ?? '', hours: p.hours,
        offersCashOut: p.offersCashOut, offersCashIn: p.offersCashIn, minAmount: String(p.minPaise / 100), maxAmount: String(p.maxPaise / 100),
        feePercent: String(p.feeRate), upiId: p.upiId ?? '', isActive: p.isActive,
      });
    } else if (policy && q.isSuccess) {
      setF((v) => ({ ...v, minAmount: v.minAmount || String(Math.max(policy.minAmount, 500)), maxAmount: v.maxAmount || String(Math.min(policy.maxAmount, 5000)) }));
    }
  }, [q.data, q.isSuccess, policy]);
  const save = useAction((body: object) => api.put<{ point: CashPoint }>('/cash/my-point', body), {
    success: (r) => (r.point.isActive ? 'Cash point saved and visible to members' : 'Cash point saved (paused)'),
    invalidate: [['cash']], silentFieldErrors: true,
  });
  if (q.isLoading) return <PageSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const fields = save.error instanceof ApiError ? save.error.fields : {};
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setF((s) => ({ ...s, [k]: v }));
  const submit = (e: FormEvent, override?: Partial<typeof blank>) => {
    e.preventDefault();
    const v = { ...f, ...override };
    save.mutate({ ...v, minAmount: Number(v.minAmount), maxAmount: Number(v.maxAmount), feePercent: Number(v.feePercent) });
  };

  return (
    <form onSubmit={submit} className="grid gap-5 lg:grid-cols-[1.4fr_1fr]" noValidate>
      <div className="space-y-5">
        {save.error && !Object.keys(fields).length && <Alert tone="danger">{(save.error as Error).message}</Alert>}
        <Card>
          <CardHeader title="Public details" description="Shown in search results to verified members." />
          <div className="grid gap-4 border-t border-ink-100 p-5 sm:grid-cols-2 sm:p-6">
            <Field label="Cash point name" htmlFor="dn" error={fields.displayName} className="sm:col-span-2">
              <Input id="dn" maxLength={60} placeholder="e.g. Sharma General Store" value={f.displayName} onChange={(e) => set('displayName', e.target.value)} invalid={!!fields.displayName} />
            </Field>
            <Field label="City" htmlFor="city" error={fields.city}><Input id="city" maxLength={60} value={f.city} onChange={(e) => set('city', e.target.value)} invalid={!!fields.city} /></Field>
            <Field label="Pincode" htmlFor="pin" error={fields.pincode}><Input id="pin" inputMode="numeric" maxLength={6} value={f.pincode} onChange={(e) => set('pincode', e.target.value.replace(/\D/g, ''))} invalid={!!fields.pincode} /></Field>
            <Field label="Area / locality" htmlFor="area" error={fields.area} className="sm:col-span-2"><Input id="area" maxLength={80} value={f.area} onChange={(e) => set('area', e.target.value)} invalid={!!fields.area} /></Field>
            <Field label="Hours" htmlFor="hours" optional error={fields.hours} className="sm:col-span-2"><Input id="hours" maxLength={100} placeholder="e.g. Mon–Sat, 10 am – 8 pm" value={f.hours} onChange={(e) => set('hours', e.target.value)} /></Field>
          </div>
        </Card>
        <Card>
          <CardHeader title="Services and limits" />
          <div className="space-y-4 border-t border-ink-100 p-5 sm:p-6">
            {fields.offersCashOut && <Alert tone="danger">{fields.offersCashOut}</Alert>}
            {([
              ['offersCashOut', 'Give cash', 'Members pay you online and you hand them cash.'],
              ['offersCashIn', 'Take cash deposits', 'Members hand you cash and you send them the money online.'],
            ] as const).map(([k, t, b]) => (
              <label key={k} className="flex cursor-pointer gap-3 rounded-xl border border-ink-200 p-4 has-[:checked]:border-brand-300 has-[:checked]:bg-brand-50/40">
                <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={f[k]} onChange={(e) => set(k, e.target.checked)} />
                <span><span className="block text-sm font-medium text-ink-900">{t}</span><span className="text-sm text-ink-500">{b}</span></span>
              </label>
            ))}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Minimum" htmlFor="min" error={fields.minAmount}><Input id="min" inputMode="numeric" prefix="₹" value={f.minAmount} onChange={(e) => set('minAmount', e.target.value.replace(/\D/g, ''))} invalid={!!fields.minAmount} /></Field>
              <Field label="Maximum" htmlFor="max" error={fields.maxAmount}><Input id="max" inputMode="numeric" prefix="₹" value={f.maxAmount} onChange={(e) => set('maxAmount', e.target.value.replace(/\D/g, ''))} invalid={!!fields.maxAmount} /></Field>
              <Field label="Your fee" htmlFor="fee" error={fields.feePercent} hint={policy ? `Up to ${policy.maxFeePercent}%` : undefined}>
                <Input id="fee" inputMode="decimal" suffix="%" value={f.feePercent} onChange={(e) => set('feePercent', e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} invalid={!!fields.feePercent} />
              </Field>
            </div>
            {policy && <p className="text-xs text-ink-500">Platform limits: {money(policy.minAmount * 100)} – {money(policy.maxAmount * 100)} per exchange.</p>}
          </div>
        </Card>
      </div>

      <div className="space-y-5">
        <Card>
          <CardHeader title="Private details" description="Shared only with members whose request you accept." />
          <div className="space-y-4 border-t border-ink-100 p-5 sm:p-6">
            <Field label="Exact meeting point" htmlFor="mp" error={fields.meetingPoint} hint="Somewhere public, e.g. your shop counter.">
              <Input id="mp" maxLength={200} prefix={<MapPin className="size-4" />} value={f.meetingPoint} onChange={(e) => set('meetingPoint', e.target.value)} invalid={!!fields.meetingPoint} />
            </Field>
            <Field label="Your UPI ID" htmlFor="upi" error={fields.upiId} hint="Members pay you here when they collect cash.">
              <Input id="upi" autoComplete="off" placeholder="name@okaxis" value={f.upiId} onChange={(e) => set('upiId', e.target.value.trim())} invalid={!!fields.upiId} />
            </Field>
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-ink-900">Visibility</p>
            {q.data ? <Badge tone={q.data.isActive ? 'success' : 'neutral'}>{q.data.isActive ? 'Live' : 'Paused'}</Badge> : <Badge>Not published</Badge>}
          </div>
          <p className="mt-1 text-sm text-ink-500">{q.data?.isActive ? 'Verified members can find you and send requests.' : 'Members can’t find you right now.'}</p>
          <div className="mt-4 grid gap-2">
            <Button type="submit" loading={save.isPending && f.isActive}>{q.data ? 'Save changes' : 'Publish cash point'}</Button>
            {q.data && (
              <Button variant="secondary" loading={save.isPending && !f.isActive}
                icon={q.data.isActive ? <PauseCircle className="size-4" /> : <PlayCircle className="size-4" />}
                onClick={(e) => { const v = !q.data!.isActive; set('isActive', v); submit(e, { isActive: v }); }}>
                {q.data.isActive ? 'Pause cash point' : 'Resume cash point'}
              </Button>
            )}
          </div>
        </Card>
      </div>
    </form>
  );
}
