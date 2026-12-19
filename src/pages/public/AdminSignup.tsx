import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useConfig, useMe } from '../../lib/queries';
import type { Me } from '../../lib/types';
import { Alert, Button, Field, Input, Skeleton } from '../../ui';
import { Logo } from '../../ui/Logo';
import { ThemeToggle } from '../../ui/ThemeToggle';
import { PasswordInput } from './Login';

export default function AdminSignup() {
  const { data: cfg, isLoading } = useConfig();
  const { data: me } = useMe();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [adminKey, setAdminKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFields({});
    setBusy(true);
    try {
      const r = await api.post<{ user: Me }>('/auth/admin/signup', { fullName, phone, password, adminKey });
      qc.setQueryData(['me'], r.user);
      qc.invalidateQueries();
      navigate(r.user.needsOnboarding ? '/onboarding' : '/app/admin', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
      setFields(err instanceof ApiError ? err.fields ?? {} : {});
    } finally {
      setBusy(false);
    }
  }

  const fieldErrors = Object.keys(fields).length > 0;

  return (
    <main className="flex min-h-dvh flex-col px-5 py-8 sm:px-10">
      <div className="flex items-center justify-between"><Link to="/"><Logo /></Link><ThemeToggle /></div>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <span className="mb-4 inline-flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><ShieldCheck className="size-5" /></span>
        <h1 className="text-2xl font-semibold text-ink-900">Admin sign up</h1>
        <p className="mt-1.5 text-sm text-ink-500">
          Create an admin account, or make your existing account an admin. You need the admin key from the server settings.
        </p>

        {me?.isAdmin ? (
          <Alert tone="success" className="mt-6">
            You’re already an admin. <Link className="font-semibold underline" to="/app/admin">Open the admin panel</Link>
          </Alert>
        ) : isLoading ? (
          <Skeleton className="mt-8 h-72" />
        ) : !cfg?.authMethods.adminSignup ? (
          <Alert tone="warning" className="mt-6">
            Admin sign-up is turned off. To turn it on, set <span className="font-mono">ADMIN_SIGNUP_KEY</span> (12+ characters) in the server’s environment settings, then reload this page.
          </Alert>
        ) : (
          <>
            {error && !fieldErrors && <Alert tone="danger" className="mt-6">{error}</Alert>}
            <form className="mt-8 space-y-5" onSubmit={submit}>
              <Field label="Full name" htmlFor="an" error={fields.fullName}>
                <Input id="an" autoComplete="name" required value={fullName} onChange={(e) => setFullName(e.target.value)} invalid={!!fields.fullName} />
              </Field>
              <Field label="Mobile number" htmlFor="ap" error={fields.phone}>
                <Input id="ap" type="tel" inputMode="tel" autoComplete="tel" required placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} invalid={!!fields.phone} />
              </Field>
              <Field label="Password" htmlFor="apw" hint="New number: choose a password (8+ characters). Existing account: enter its current password." error={fields.password}>
                <PasswordInput id="apw" value={password} onChange={setPassword} autoComplete="new-password" invalid={!!fields.password} />
              </Field>
              <Field label="Admin key" htmlFor="ak" error={fields.adminKey}>
                <Input id="ak" type="password" autoComplete="off" required value={adminKey} onChange={(e) => setAdminKey(e.target.value)} invalid={!!fields.adminKey} />
              </Field>
              <Button type="submit" className="w-full" size="lg" loading={busy}>Create admin access</Button>
            </form>
            <p className="mt-6 text-center text-sm text-ink-500">
              Already an admin? <Link className="font-semibold text-brand-600 hover:underline" to="/login?next=/app/admin">Sign in</Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
