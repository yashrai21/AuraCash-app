import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Landmark, Scale, ShieldCheck } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAction } from '../../../lib/queries';
import type { Me } from '../../../lib/types';
import { Button, Card } from '../../../ui';
import { Link } from 'react-router-dom';

export function ActivateLending() {
  const qc = useQueryClient();
  const [ack, setAck] = useState(false);
  const enable = useAction(() => api.post<{ user: Me }>('/me/lender/enable', { acknowledgeRisk: true }), {
    success: 'Lending activated',
    onSuccess: (r) => qc.setQueryData(['me'], r.user),
  });
  return (
    <Card className="mx-auto max-w-2xl overflow-hidden">
      <div data-theme="dark" className="panel-strong px-7 py-8 text-white sm:px-9">
        <div className="flex size-11 items-center justify-center rounded-xl bg-white/10"><Landmark className="size-5" /></div>
        <h1 className="mt-5 text-2xl font-semibold">Activate lending</h1>
        <p className="mt-2 max-w-md text-ink-600">Use the same AuraCash account to fund verified borrowers at a rate you choose.</p>
      </div>
      <div className="space-y-5 px-7 py-7 sm:px-9">
        {[
          { icon: <Scale />, t: 'You set the rate', b: 'Make offers on reviewed requests, up to the platform interest cap.' },
          { icon: <ShieldCheck />, t: 'Verified borrowers only', b: 'Every borrower has completed KYC and every request is reviewed before listing.' },
          { icon: <AlertTriangle />, t: 'Your capital is at risk', b: 'Loans are unsecured. Borrowers may repay late or not at all. Returns are not guaranteed.' },
        ].map((x) => (
          <div key={x.t} className="flex gap-4">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-ink-50 text-ink-700 ring-1 ring-ink-200 [&>svg]:size-4">{x.icon}</div>
            <div><p className="font-medium text-ink-900">{x.t}</p><p className="text-sm text-ink-500">{x.b}</p></div>
          </div>
        ))}
        <label className="flex cursor-pointer gap-3 rounded-xl border border-ink-200 bg-ink-25 p-4 text-sm text-ink-700">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>I have read the <Link to="/disclosures" className="font-medium text-brand-700 underline">risk disclosures</Link> and understand I may lose the money I lend.</span>
        </label>
        <Button size="lg" className="w-full" disabled={!ack} loading={enable.isPending} onClick={() => enable.mutate(undefined)}>Activate lending</Button>
      </div>
    </Card>
  );
}
