import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Laptop, LogOut, Smartphone } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { Me } from '../../lib/types';
import { useAction, useConfig, useMe } from '../../lib/queries';
import { dateTime, relative } from '../../lib/format';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, Field, Input, PageHeader, PageSkeleton } from '../../ui';

interface Session { id: string; ip: string | null; userAgent: string | null; createdAt: string; lastSeenAt: string; current: boolean }

function describe(ua: string | null) {
  if (!ua) return { name: 'Unknown device', mobile: false };
  const mobile = /Mobile|Android|iPhone/i.test(ua);
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua) ? 'macOS' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : '';
  return { name: `${browser}${os ? ` on ${os}` : ''}`, mobile };
}

function PasswordCard() {
  const { data: me } = useMe();
  const { data: cfg } = useConfig();
  const qc = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const save = useAction((body: object) => api.post<{ user: Me }>('/me/password', body), {
    success: () => (me?.hasPassword ? 'Password changed. Other devices were signed out.' : 'Password set'),
    invalidate: [['sessions']],
    silentFieldErrors: true,
    onSuccess: (r) => { qc.setQueryData(['me'], r.user); setCurrent(''); setNext(''); setConfirm(''); },
  });
  if (!me || !cfg?.authMethods.password) return null;
  const fields = save.error instanceof ApiError ? save.error.fields : {};
  const mismatch = confirm.length > 0 && confirm !== next;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (mismatch) return;
    save.mutate(me.hasPassword ? { currentPassword: current, newPassword: next } : { newPassword: next });
  };
  return (
    <Card className="mb-6 max-w-3xl">
      <CardHeader title={<span className="flex items-center gap-2"><KeyRound className="size-4 text-ink-400" />Password</span>}
        description={me.hasPassword
          ? `Sign in with ${me.phone ?? 'your mobile number'} and this password. Changing it signs out your other devices.`
          : 'Set a password to sign in with your mobile number without waiting for a code.'} />
      <div className="border-t border-ink-100 px-5 py-5 sm:px-6">
        {!me.phone ? (
          <Alert tone="info">Add a mobile number in your <Link to="/app/profile" className="font-medium underline">profile</Link> first — it’s what you’ll sign in with.</Alert>
        ) : (
          <form onSubmit={submit} className="grid max-w-md gap-4" noValidate>
            {save.error && !Object.keys(fields).length && <Alert tone="danger">{(save.error as Error).message}</Alert>}
            {me.hasPassword && (
              <Field label="Current password" htmlFor="cur" error={fields.currentPassword}>
                <Input id="cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
              </Field>
            )}
            <Field label="New password" htmlFor="new" hint="At least 8 characters." error={fields.newPassword}>
              <Input id="new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} invalid={!!fields.newPassword} />
            </Field>
            <Field label="Confirm new password" htmlFor="conf" error={mismatch ? 'Passwords don’t match.' : undefined}>
              <Input id="conf" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={mismatch} />
            </Field>
            <div><Button type="submit" loading={save.isPending} disabled={next.length < 8 || confirm !== next || (me.hasPassword && !current)}>
              {me.hasPassword ? 'Change password' : 'Set password'}
            </Button></div>
          </form>
        )}
      </div>
    </Card>
  );
}

export default function Security() {
  const q = useQuery({ queryKey: ['sessions'], queryFn: async () => (await api.get<{ sessions: Session[] }>('/auth/sessions')).sessions });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const revoke = useAction((id: string) => api.del(`/auth/sessions/${id}`), { success: 'Device signed out', invalidate: [['sessions']] });
  const all = useAction(() => api.post('/auth/logout-all'), { success: 'Signed out everywhere', onSuccess: () => { qc.clear(); navigate('/login', { replace: true }); } });
  if (q.isLoading) return <PageSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <>
      <PageHeader title="Security" description="Your password and the devices signed in to your account."
        actions={<Button variant="danger" icon={<LogOut className="size-4" />} loading={all.isPending} onClick={() => all.mutate(undefined)}>Sign out everywhere</Button>} />
      <PasswordCard />
      <Card className="max-w-3xl">
        <CardHeader title="Active sessions" description="Sessions expire automatically after inactivity. If you don’t recognise a device, sign it out and review your contact details." />
        <ul className="divide-y divide-ink-100 border-t border-ink-100">
          {q.data!.map((s) => {
            const d = describe(s.userAgent);
            return (
              <li key={s.id} className="flex items-center gap-4 px-5 py-4 sm:px-6">
                <span className="flex size-10 items-center justify-center rounded-xl bg-ink-50 text-ink-500 ring-1 ring-ink-200">{d.mobile ? <Smartphone className="size-[18px]" /> : <Laptop className="size-[18px]" />}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium text-ink-900">{d.name}{s.current && <Badge tone="success">This device</Badge>}</p>
                  <p className="text-xs text-ink-500">{s.ip ?? 'Unknown IP'} · active {relative(s.lastSeenAt)} · signed in {dateTime(s.createdAt)}</p>
                </div>
                {!s.current && <Button size="sm" variant="ghost" loading={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>Sign out</Button>}
              </li>
            );
          })}
        </ul>
      </Card>
    </>
  );
}
