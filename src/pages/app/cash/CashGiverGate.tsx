import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BadgeCheck, Banknote, ShieldCheck, Store } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAction, useMe } from '../../../lib/queries';
import type { Me } from '../../../lib/types';
import { Button, ButtonLink, Card, EmptyState } from '../../../ui';

function ActivateCashGiver() {
  const qc = useQueryClient();
  const [ack, setAck] = useState(false);
  const enable = useAction(() => api.post<{ user: Me }>('/cash/giver/enable', { acknowledgeRisk: true }), {
    success: 'You’re now a cash giver',
    onSuccess: (r) => qc.setQueryData(['me'], r.user),
  });
  return (
    <Card className="mx-auto max-w-2xl overflow-hidden">
      <div data-theme="dark" className="panel-strong px-7 py-8 text-white sm:px-9">
        <div className="flex size-11 items-center justify-center rounded-xl bg-white/10"><Banknote className="size-5" /></div>
        <h1 className="mt-5 text-2xl font-semibold">Become a cash giver</h1>
        <p className="mt-2 max-w-md text-ink-600">Help verified members nearby swap cash and online money, and earn a small fee you set.</p>
      </div>
      <div className="space-y-5 px-7 py-7 sm:px-9">
        {[
          { icon: <Store />, t: 'Your cash point, your rules', b: 'Choose your area, hours, amount limits, services and fee. Pause any time.' },
          { icon: <ShieldCheck />, t: 'Verified members only', b: 'Everyone who sends you a request has completed KYC. You accept or decline each one.' },
          { icon: <AlertTriangle />, t: 'Check before you hand over', b: 'Only hand over cash after the online payment shows in your own bank or UPI app. You are responsible for the cash you hold, and for following the law on cash handling.' },
        ].map((x) => (
          <div key={x.t} className="flex gap-4">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-ink-50 text-ink-700 ring-1 ring-ink-200 [&>svg]:size-4">{x.icon}</div>
            <div><p className="font-medium text-ink-900">{x.t}</p><p className="text-sm text-ink-500">{x.b}</p></div>
          </div>
        ))}
        <label className="flex cursor-pointer gap-3 rounded-xl border border-ink-200 bg-ink-25 p-4 text-sm text-ink-700">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>I have read the <Link to="/disclosures" className="font-medium text-brand-700 underline">disclosures</Link>. I’ll only exchange with members through AuraCash and will confirm each step honestly.</span>
        </label>
        <Button size="lg" className="w-full" disabled={!ack} loading={enable.isPending} onClick={() => enable.mutate(undefined)}>Become a cash giver</Button>
      </div>
    </Card>
  );
}

export function KycGate({ children, action }: { children: ReactNode; action: string }) {
  const { data: me } = useMe();
  if (me && me.kycStatus !== 'verified') {
    return (
      <Card>
        <EmptyState icon={<BadgeCheck />} title={me.kycStatus === 'pending' ? 'KYC under review' : 'Verify your identity first'}
          description={me.kycStatus === 'pending' ? `You’ll be able to ${action} as soon as your KYC is verified.` : `Cash exchanges are only between KYC-verified members. Verify to ${action}.`}
          action={me.kycStatus !== 'pending' && <ButtonLink to="/app/kyc" size="sm">Complete KYC</ButtonLink>} />
      </Card>
    );
  }
  return <>{children}</>;
}

/** Giver pages need KYC and the cash giver role. */
export function CashGiverGate({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  return (
    <KycGate action="become a cash giver">
      {me?.cashGiverEnabled ? children : <ActivateCashGiver />}
    </KycGate>
  );
}
