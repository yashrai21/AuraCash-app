import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Lock, ShieldCheck, Video } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAction, useMe } from '../../lib/queries';
import { date, money } from '../../lib/format';
import { occupationLabel } from '../../lib/labels';
import { Alert, Button, ButtonLink, Card, CardHeader, DescriptionList, ErrorState, Field, Input, PageHeader, PageSkeleton, Select } from '../../ui';

interface KycResponse {
  states: string[]; occupations: string[];
  kyc: null | {
    status: 'pending' | 'verified' | 'rejected'; legalName: string; dateOfBirth: string; panMasked: string; addressLine: string; city: string; state: string;
    pincode: string; occupation: string; monthlyIncome: number; bankAccountHolder: string; bankAccountMasked: string; bankIfsc: string;
    submittedAt: string; reviewedAt: string | null; rejectionReason: string | null;
  };
}

const empty = { legalName: '', dateOfBirth: '', pan: '', addressLine: '', city: '', state: '', pincode: '', occupation: '', monthlyIncome: '', bankAccountHolder: '', bankAccountNumber: '', bankAccountConfirm: '', bankIfsc: '' };

export default function Kyc() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['kyc'], queryFn: () => api.get<KycResponse>('/kyc') });
  const [f, setF] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    const k = q.data?.kyc;
    if (k?.status === 'rejected') {
      setF({ ...empty, legalName: k.legalName, dateOfBirth: k.dateOfBirth, addressLine: k.addressLine, city: k.city, state: k.state, pincode: k.pincode,
        occupation: k.occupation, monthlyIncome: String(k.monthlyIncome), bankAccountHolder: k.bankAccountHolder, bankIfsc: k.bankIfsc });
    } else if (!k && me?.fullName) setF((x) => ({ ...x, legalName: x.legalName || me.fullName!, bankAccountHolder: x.bankAccountHolder || me.fullName! }));
  }, [q.data, me?.fullName]);

  const submit = useAction(async () => {
    setErrors({});
    if (f.bankAccountNumber !== f.bankAccountConfirm) {
      setErrors({ bankAccountConfirm: 'Account numbers don’t match.' });
      throw new ApiError(400, 'validation', 'Account numbers don’t match.');
    }
    const { bankAccountConfirm: _c, ...rest } = f;
    try { await api.post('/kyc', { ...rest, monthlyIncome: Number(f.monthlyIncome || 0) }); }
    catch (e) { if (e instanceof ApiError) setErrors(e.fields); throw e; }
  }, { success: 'KYC submitted for review', invalidate: [['kyc'], ['me']], onSuccess: () => { setEditing(false); qc.invalidateQueries({ queryKey: ['me'] }); } });

  if (q.isLoading) return <PageSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const k = q.data!.kyc;
  const showForm = !k || (k.status === 'rejected' && editing);

  return (
    <>
      <PageHeader title="KYC verification" description="Required for both borrowing and lending. You only do this once." />
      {k?.status === 'verified' && <Alert tone="success" title="Your identity is verified" className="mb-6">Verified on {date(k.reviewedAt)}. Contact support if any verified details change.</Alert>}
      {k?.status === 'pending' && (
        <Alert tone="info" title="Under review — finish faster with video KYC" className="mb-6"
          action={<ButtonLink to="/app/kyc/video" size="sm" icon={<Video className="size-4" />}>Start video KYC</ButtonLink>}>
          Submitted {date(k.submittedAt)}. Join a short live video call with a KYC officer to get verified, usually in under 5 minutes. Keep your PAN card ready.
        </Alert>
      )}
      {k?.status === 'rejected' && !editing && (
        <Alert tone="danger" title="We couldn’t verify your details" className="mb-6" action={<Button size="sm" onClick={() => setEditing(true)}>Update & resubmit</Button>}>{k.rejectionReason}</Alert>
      )}

      {showForm ? (
        <form onSubmit={(e) => { e.preventDefault(); submit.mutate(undefined); }} className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
          <div className="space-y-6">
            <Card>
              <CardHeader title="Identity" description="As printed on your PAN card." />
              <div className="grid gap-4 px-5 pb-6 sm:grid-cols-2 sm:px-6">
                <Field label="Full legal name" htmlFor="ln" error={errors.legalName} className="sm:col-span-2"><Input id="ln" value={f.legalName} onChange={set('legalName')} invalid={!!errors.legalName} autoComplete="name" /></Field>
                <Field label="Date of birth" htmlFor="dob" error={errors.dateOfBirth}><Input id="dob" type="date" value={f.dateOfBirth} onChange={set('dateOfBirth')} invalid={!!errors.dateOfBirth} max={new Date().toISOString().slice(0, 10)} /></Field>
                <Field label="PAN" htmlFor="pan" error={errors.pan} hint="10 characters, e.g. ABCDE1234F"><Input id="pan" value={f.pan} onChange={(e) => setF((x) => ({ ...x, pan: e.target.value.toUpperCase().slice(0, 10) }))} invalid={!!errors.pan} className="font-mono uppercase tracking-wider" autoComplete="off" /></Field>
              </div>
            </Card>
            <Card>
              <CardHeader title="Address & income" />
              <div className="grid gap-4 px-5 pb-6 sm:grid-cols-2 sm:px-6">
                <Field label="Address" htmlFor="addr" error={errors.addressLine} className="sm:col-span-2"><Input id="addr" value={f.addressLine} onChange={set('addressLine')} invalid={!!errors.addressLine} autoComplete="street-address" /></Field>
                <Field label="City" htmlFor="city" error={errors.city}><Input id="city" value={f.city} onChange={set('city')} invalid={!!errors.city} autoComplete="address-level2" /></Field>
                <Field label="State" htmlFor="state" error={errors.state}>
                  <Select id="state" value={f.state} onChange={set('state')} invalid={!!errors.state}>
                    <option value="" disabled>Select state</option>
                    {q.data!.states.map((s) => <option key={s}>{s}</option>)}
                  </Select>
                </Field>
                <Field label="PIN code" htmlFor="pin" error={errors.pincode}><Input id="pin" inputMode="numeric" value={f.pincode} onChange={(e) => setF((x) => ({ ...x, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))} invalid={!!errors.pincode} autoComplete="postal-code" /></Field>
                <Field label="Occupation" htmlFor="occ" error={errors.occupation}>
                  <Select id="occ" value={f.occupation} onChange={set('occupation')} invalid={!!errors.occupation}>
                    <option value="" disabled>Select occupation</option>
                    {q.data!.occupations.map((o) => <option key={o} value={o}>{occupationLabel[o] ?? o}</option>)}
                  </Select>
                </Field>
                <Field label="Monthly income" htmlFor="inc" error={errors.monthlyIncome} hint="Net take-home. Shown to lenders." className="sm:col-span-2"><Input id="inc" inputMode="numeric" prefix="₹" value={f.monthlyIncome} onChange={(e) => setF((x) => ({ ...x, monthlyIncome: e.target.value.replace(/\D/g, '').slice(0, 9) }))} invalid={!!errors.monthlyIncome} /></Field>
              </div>
            </Card>
            <Card>
              <CardHeader title="Bank account" description="Loans are paid into, and repayments made from, this account." />
              <div className="grid gap-4 px-5 pb-6 sm:grid-cols-2 sm:px-6">
                <Field label="Account holder name" htmlFor="bh" error={errors.bankAccountHolder} className="sm:col-span-2"><Input id="bh" value={f.bankAccountHolder} onChange={set('bankAccountHolder')} invalid={!!errors.bankAccountHolder} /></Field>
                <Field label="Account number" htmlFor="ba" error={errors.bankAccountNumber}><Input id="ba" inputMode="numeric" value={f.bankAccountNumber} onChange={(e) => setF((x) => ({ ...x, bankAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 18) }))} invalid={!!errors.bankAccountNumber} className="font-mono" autoComplete="off" /></Field>
                <Field label="Confirm account number" htmlFor="bc" error={errors.bankAccountConfirm}><Input id="bc" inputMode="numeric" value={f.bankAccountConfirm} onChange={(e) => setF((x) => ({ ...x, bankAccountConfirm: e.target.value.replace(/\D/g, '').slice(0, 18) }))} invalid={!!errors.bankAccountConfirm} className="font-mono" autoComplete="off" onPaste={(e) => e.preventDefault()} /></Field>
                <Field label="IFSC" htmlFor="ifsc" error={errors.bankIfsc}><Input id="ifsc" value={f.bankIfsc} onChange={(e) => setF((x) => ({ ...x, bankIfsc: e.target.value.toUpperCase().slice(0, 11) }))} invalid={!!errors.bankIfsc} className="font-mono uppercase" /></Field>
              </div>
            </Card>
          </div>
          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <Card className="p-6">
              <ul className="space-y-4 text-sm text-ink-600">
                <li className="flex gap-3"><Lock className="mt-0.5 size-4 shrink-0 text-brand-600" />PAN and account numbers are encrypted at rest and never shown in full to other members unless a payment is due to you.</li>
                <li className="flex gap-3"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-600" />Reviewed by the AuraCash team. Access to your documents is logged.</li>
                <li className="flex gap-3"><Clock className="mt-0.5 size-4 shrink-0 text-brand-600" />Typically reviewed within one business day.</li>
              </ul>
              <Button type="submit" size="lg" className="mt-6 w-full" loading={submit.isPending}>Submit for verification</Button>
              {k?.status === 'rejected' && <Button variant="ghost" className="mt-2 w-full" onClick={() => setEditing(false)}>Cancel</Button>}
            </Card>
          </aside>
        </form>
      ) : k ? (
        <Card className="max-w-2xl">
          <CardHeader title="Submitted details" />
          <div className="px-5 pb-5 sm:px-6">
            <DescriptionList items={[
              { label: 'Legal name', value: k.legalName },
              { label: 'Date of birth', value: date(k.dateOfBirth) },
              { label: 'PAN', value: <span className="font-mono">{k.panMasked}</span> },
              { label: 'Address', value: `${k.addressLine}, ${k.city}, ${k.state} ${k.pincode}` },
              { label: 'Occupation', value: occupationLabel[k.occupation] ?? k.occupation },
              { label: 'Monthly income', value: money(k.monthlyIncome * 100) },
              { label: 'Bank account', value: <span className="font-mono">{k.bankAccountMasked} · {k.bankIfsc}</span> },
            ]} />
          </div>
        </Card>
      ) : null}
    </>
  );
}
