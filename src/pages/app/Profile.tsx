import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Mail, Smartphone } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAction, useConfig, useMe } from '../../lib/queries';
import type { Me } from '../../lib/types';
import { date } from '../../lib/format';
import { kycStatus } from '../../lib/labels';
import { Alert, Avatar, Badge, Button, Card, CardHeader, Field, Input, Modal, PageHeader } from '../../ui';
import { OtpInput } from '../../ui/OtpInput';
import { useToast } from '../../ui/toast';

function ContactModal({ channel, onClose }: { channel: 'sms' | 'email' | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [value, setValue] = useState('');
  const [challenge, setChallenge] = useState<{ challengeId: string; maskedDestination: string } | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { setValue(''); setChallenge(null); setCode(''); setErr(undefined); }, [channel]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(undefined);
    try { await fn(); } catch (e) { setErr(e instanceof ApiError ? e.message : 'Something went wrong.'); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!channel} onClose={onClose} size="sm" title={channel === 'sms' ? 'Update mobile number' : 'Update email address'}
      description={challenge ? `Enter the code sent to ${challenge.maskedDestination}.` : 'We’ll send a code to confirm you own it.'}>
      {err && <Alert tone="danger" className="mb-4">{err}</Alert>}
      {!challenge ? (
        <form onSubmit={(e) => { e.preventDefault(); run(async () => setChallenge(await api.post('/me/contact/start', { channel, destination: value }))); }}>
          {channel === 'sms'
            ? <Field label="New mobile number" htmlFor="c"><Input id="c" type="tel" prefix="+91" value={value} onChange={(e) => setValue(e.target.value)} autoFocus /></Field>
            : <Field label="New email address" htmlFor="c"><Input id="c" type="email" value={value} onChange={(e) => setValue(e.target.value)} autoFocus /></Field>}
          <Button type="submit" className="mt-4 w-full" loading={busy} disabled={value.length < 5}>Send code</Button>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); run(async () => {
          const r = await api.post<{ user: Me }>('/me/contact/verify', { challengeId: challenge.challengeId, code });
          qc.setQueryData(['me'], r.user); toast('success', 'Contact updated'); onClose();
        }); }}>
          <OtpInput value={code} onChange={setCode} autoFocus invalid={!!err} />
          <Button type="submit" className="mt-5 w-full" loading={busy} disabled={code.length !== 6}>Verify</Button>
        </form>
      )}
    </Modal>
  );
}

export default function Profile() {
  const { data: me } = useMe();
  const methods = useConfig().data?.authMethods;
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [name, setName] = useState(me?.fullName ?? '');
  const [contact, setContact] = useState<'sms' | 'email' | null>(null);

  useEffect(() => {
    const linked = params.get('linked'); const oerr = params.get('oauth_error');
    if (linked) toast('success', `${linked === 'google' ? 'Google' : 'Apple'} account linked`);
    if (oerr) toast('error', oerr === 'oauth_already_linked' ? 'That account is already linked to another AuraCash user.' : 'Linking failed. Please try again.');
    if (linked || oerr) { qc.invalidateQueries({ queryKey: ['me'] }); setParams({}, { replace: true }); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const saveName = useAction((fullName: string) => api.patch<{ user: Me }>('/me', { fullName }), { success: 'Name updated', onSuccess: (r) => qc.setQueryData(['me'], r.user) });
  const unlink = useAction((p: string) => api.del<{ user: Me }>(`/me/oauth/${p}`), { success: 'Sign-in method removed', onSuccess: (r) => qc.setQueryData(['me'], r.user) });
  if (!me) return null;
  const ks = kycStatus[me.kycStatus];

  return (
    <>
      <PageHeader title="Profile" description="Your personal details and the ways you sign in." />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <Card className="p-6">
          <div className="flex items-center gap-4">
            <Avatar name={me.fullName} size="lg" />
            <div>
              <p className="text-lg font-semibold text-ink-900">{me.fullName}</p>
              <p className="text-sm text-ink-500">Member since {date(me.memberSince, { month: 'long', year: 'numeric' })}</p>
            </div>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-ink-25 p-3 ring-1 ring-ink-100"><p className="text-xs text-ink-500">KYC</p><div className="mt-1"><Badge tone={ks.tone}>{ks.label}</Badge></div></div>
            <div className="rounded-xl bg-ink-25 p-3 ring-1 ring-ink-100"><p className="text-xs text-ink-500">Lending</p><div className="mt-1"><Badge tone={me.lenderEnabled ? 'success' : 'neutral'}>{me.lenderEnabled ? 'Active' : 'Not activated'}</Badge></div></div>
          </div>
          <form className="mt-6" onSubmit={(e) => { e.preventDefault(); saveName.mutate(name); }}>
            <Field label="Full name" htmlFor="name"><Input id="name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Button type="submit" variant="secondary" className="mt-3" size="sm" disabled={name.trim() === me.fullName || name.trim().length < 2} loading={saveName.isPending}>Save name</Button>
          </form>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Contact & sign-in" description="Any verified contact can be used to sign in and to recover your account." />
            <ul className="divide-y divide-ink-100 border-t border-ink-100">
              {([
                { ch: 'sms' as const, icon: <Smartphone className="size-4" />, label: 'Mobile number', value: me.phone, verified: me.phoneVerified, enabled: methods?.phone },
                { ch: 'email' as const, icon: <Mail className="size-4" />, label: 'Email address', value: me.email, verified: me.emailVerified, enabled: methods?.email },
              ]).map((c) => (
                <li key={c.ch} className="flex items-center gap-4 px-5 py-4 sm:px-6">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-ink-50 text-ink-500 ring-1 ring-ink-200">{c.icon}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-ink-500">{c.label}</p>
                    <p className="truncate text-sm font-medium text-ink-900">{c.value ?? <span className="font-normal text-ink-400">Not added</span>}
                      {c.value && c.verified && <CheckCircle2 className="ml-1.5 inline size-3.5 text-emerald-600" aria-label="Verified" />}</p>
                  </div>
                  <Button size="sm" variant="secondary" disabled={!c.enabled} title={c.enabled ? undefined : 'This channel is not configured'} onClick={() => setContact(c.ch)}>{c.value ? 'Change' : 'Add'}</Button>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Linked accounts" />
            <ul className="divide-y divide-ink-100 border-t border-ink-100">
              {(['google', 'apple'] as const).map((p) => {
                const linked = me.linkedProviders.includes(p);
                const available = methods?.[p];
                return (
                  <li key={p} className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
                    <div>
                      <p className="text-sm font-medium text-ink-900">{p === 'google' ? 'Google' : 'Apple'}</p>
                      <p className="text-xs text-ink-500">{linked ? 'Linked — you can sign in with this account' : available ? 'Not linked' : 'Not available on this deployment'}</p>
                    </div>
                    {linked ? (
                      <Button size="sm" variant="ghost" loading={unlink.isPending && unlink.variables === p} onClick={() => unlink.mutate(p)}>Unlink</Button>
                    ) : available ? (
                      <a href={`/api/auth/oauth/${p}/start?intent=link`} className="rounded-xl border border-ink-200 px-3 py-1.5 text-[13px] font-medium text-ink-800 hover:bg-ink-25">Link</a>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>
      <ContactModal channel={contact} onClose={() => setContact(null)} />
    </>
  );
}
