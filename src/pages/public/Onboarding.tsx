import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';
import type { Me } from '../../lib/types';
import { Button, Field, Input, Card } from '../../ui';
import { Logo } from '../../ui/Logo';

export default function Onboarding() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex min-h-dvh flex-col items-center bg-ink-50 px-5 py-10">
      <Logo />
      <Card className="mt-12 w-full max-w-md p-7 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">Welcome to AuraCash</p>
        <h1 className="mt-2 text-2xl font-semibold text-ink-900">What should we call you?</h1>
        <p className="mt-1.5 text-sm text-ink-500">Use your full name. You’ll verify your legal name during KYC.</p>
        <form className="mt-6" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true); setError(undefined);
          try {
            const r = await api.patch<{ user: Me }>('/me', { fullName: name });
            qc.setQueryData(['me'], r.user);
            navigate('/app', { replace: true });
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Something went wrong.');
          } finally { setBusy(false); }
        }}>
          <Field label="Full name" htmlFor="name" error={error}>
            <Input id="name" autoFocus autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} invalid={!!error} placeholder="e.g. Ananya Sharma" />
          </Field>
          <Button type="submit" size="lg" className="mt-5 w-full" loading={busy} disabled={name.trim().length < 2}>Continue</Button>
        </form>
      </Card>
    </div>
  );
}
