import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Mail, Smartphone } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useConfig } from '../../lib/queries';
import type { Me } from '../../lib/types';
import { Alert, Button, Field, Input, Segmented, Skeleton } from '../../ui';
import { OtpInput } from '../../ui/OtpInput';
import { Logo } from '../../ui/Logo';

const OAUTH_ERRORS: Record<string, string> = {
  google_unavailable: 'Google sign-in is not available right now. Use your phone or email instead.',
  apple_unavailable: 'Apple sign-in is not available right now. Use your phone or email instead.',
  oauth_cancelled: 'Sign-in was cancelled.',
  oauth_state: 'Your sign-in session expired. Please try again.',
  oauth_failed: 'We couldn’t verify your account with the provider. Please try again.',
  oauth_account_conflict: 'That email is linked to an account that already uses a different login for this provider.',
  account_suspended: 'This account has been suspended. Contact support for help.',
};

interface Challenge { challengeId: string; maskedDestination: string; expiresAt: string; resendAvailableAt: string; channel: 'sms' | 'email' }

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
    </svg>
  );
}
function AppleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" fill="currentColor" aria-hidden>
      <path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9a4.8 4.8 0 0 0-3.8-2c-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9a5 5 0 0 0-4.2 2.6c-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.4.8c1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.6-4.1zM13.9 5c.7-.8 1.2-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z" />
    </svg>
  );
}

export function Login() {
  const { data: cfg, isLoading } = useConfig();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const methods = cfg?.authMethods;
  const [channel, setChannel] = useState<'sms' | 'email'>('sms');
  const [destination, setDestination] = useState('');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(params.get('error') ? OAUTH_ERRORS[params.get('error')!] ?? 'Sign-in failed. Please try again.' : null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const next = params.get('next')?.startsWith('/app') ? params.get('next')! : '/app';

  useEffect(() => {
    if (methods && !methods.phone && methods.email) setChannel('email');
  }, [methods]);
  useEffect(() => {
    if (!challenge) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [challenge]);

  const resendIn = challenge ? Math.max(0, Math.ceil((new Date(challenge.resendAvailableAt).getTime() - now) / 1000)) : 0;
  const otpMethods = methods ? [methods.phone && 'sms', methods.email && 'email'].filter(Boolean) as ('sms' | 'email')[] : [];
  const noMethods = methods && !methods.phone && !methods.email && !methods.google && !methods.apple;

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const c = await api.post<Challenge>('/auth/otp/start', { channel, destination });
      setChallenge(c);
      setCode('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(value = code) {
    if (!challenge || value.length !== 6) return;
    setError(null);
    setBusy(true);
    try {
      const r = await api.post<{ user: Me; isNewUser: boolean }>('/auth/otp/verify', { challengeId: challenge.challengeId, code: value });
      qc.setQueryData(['me'], r.user);
      navigate(r.user.needsOnboarding ? '/onboarding' : next, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
      if (err instanceof ApiError && ['otp_locked', 'otp_expired'].includes(err.code)) setCode('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.05fr]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-ink-950 p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_60%_at_20%_0%,rgb(91_95_232/0.4),transparent_70%)]" aria-hidden />
        <Logo tone="light" className="relative" />
        <div className="relative mt-auto max-w-md">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight">Borrow with clarity.<br />Lend with confidence.</h2>
          <p className="mt-4 text-ink-300">One verified account gives you both a borrower and a lender workspace. Switch any time.</p>
          <ul className="mt-8 space-y-3 text-sm text-ink-300">
            <li>• Every member is KYC-verified before transacting</li>
            <li>• Exact monthly instalment shown before you accept</li>
            <li>• Every payment confirmed by both sides</li>
          </ul>
        </div>
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="lg:hidden"><Logo /></div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          {!challenge ? (
            <>
              <h1 className="text-2xl font-semibold text-ink-900">Sign in or create an account</h1>
              <p className="mt-1.5 text-sm text-ink-500">We’ll send a one-time code. New here? Your account is created when you verify.</p>

              {error && <Alert tone="danger" className="mt-6">{error}</Alert>}

              {isLoading ? (
                <div className="mt-8 space-y-3"><Skeleton className="h-11" /><Skeleton className="h-11" /><Skeleton className="h-11" /></div>
              ) : noMethods ? (
                <Alert tone="warning" title="Sign-in is not configured" className="mt-6">
                  No sign-in provider has been configured for this deployment yet. An administrator needs to add SMS, email or OAuth credentials.
                </Alert>
              ) : (
                <>
                  {(methods?.google || methods?.apple) && (
                    <div className="mt-8 grid gap-2.5">
                      {methods.google && (
                        <a href="/api/auth/oauth/google/start" className="flex h-11 items-center justify-center gap-2.5 rounded-xl border border-ink-200 bg-white text-sm font-medium text-ink-800 shadow-card hover:bg-ink-25">
                          <GoogleIcon /> Continue with Google
                        </a>
                      )}
                      {methods.apple && (
                        <a href="/api/auth/oauth/apple/start" className="flex h-11 items-center justify-center gap-2.5 rounded-xl bg-black text-sm font-medium text-white hover:bg-ink-900">
                          <AppleIcon /> Continue with Apple
                        </a>
                      )}
                    </div>
                  )}

                  {otpMethods.length > 0 && (
                    <>
                      {(methods?.google || methods?.apple) && (
                        <div className="my-6 flex items-center gap-3 text-xs text-ink-400"><span className="h-px flex-1 bg-ink-200" />or<span className="h-px flex-1 bg-ink-200" /></div>
                      )}
                      <form onSubmit={sendCode} className={methods?.google || methods?.apple ? '' : 'mt-8'}>
                        {otpMethods.length > 1 && (
                          <Segmented className="mb-4 w-full" value={channel} onChange={(v) => { setChannel(v); setDestination(''); setError(null); }}
                            ariaLabel="Sign-in method"
                            options={[{ value: 'sms', label: <><Smartphone className="size-3.5" />Phone</> }, { value: 'email', label: <><Mail className="size-3.5" />Email</> }]} />
                        )}
                        {channel === 'sms' ? (
                          <Field label="Mobile number" htmlFor="dest">
                            <Input id="dest" type="tel" inputMode="tel" autoComplete="tel" required prefix="+91" placeholder="98765 43210"
                              value={destination} onChange={(e) => setDestination(e.target.value)} />
                          </Field>
                        ) : (
                          <Field label="Email address" htmlFor="dest">
                            <Input id="dest" type="email" autoComplete="email" required placeholder="you@example.com"
                              value={destination} onChange={(e) => setDestination(e.target.value)} />
                          </Field>
                        )}
                        <Button type="submit" size="lg" className="mt-4 w-full" loading={busy}>Send code</Button>
                      </form>
                    </>
                  )}
                </>
              )}
              <p className="mt-8 text-xs leading-relaxed text-ink-400">
                By continuing you agree to AuraCash’s terms and acknowledge the <Link to="/disclosures" className="underline hover:text-ink-600">risk disclosures</Link>.
                Lost access to your phone? Sign in with your email, Google or Apple account and update your number from Profile, or <Link to="/help" className="underline hover:text-ink-600">contact support</Link>.
              </p>
            </>
          ) : (
            <>
              <button onClick={() => { setChallenge(null); setError(null); }} className="mb-6 inline-flex items-center gap-1.5 self-start text-sm text-ink-500 hover:text-ink-800">
                <ArrowLeft className="size-4" /> Use a different {challenge.channel === 'sms' ? 'number' : 'email'}
              </button>
              <h1 className="text-2xl font-semibold text-ink-900">Enter your code</h1>
              <p className="mt-1.5 text-sm text-ink-500">We sent a 6-digit code to <span className="font-medium text-ink-800">{challenge.maskedDestination}</span>. It expires in 10 minutes.</p>
              {error && <Alert tone="danger" className="mt-6">{error}</Alert>}
              <form className="mt-8" onSubmit={(e) => { e.preventDefault(); verify(); }}>
                <OtpInput value={code} autoFocus invalid={!!error} disabled={busy}
                  onChange={(v) => { setCode(v); if (v.length === 6) verify(v); }} />
                <Button type="submit" size="lg" className="mt-6 w-full" loading={busy} disabled={code.length !== 6}>Verify and continue</Button>
              </form>
              <div className="mt-5 text-center text-sm text-ink-500">
                {resendIn > 0 ? (
                  <span>Resend code in <span className="tnum font-medium text-ink-700">{resendIn}s</span></span>
                ) : (
                  <button className="font-medium text-brand-700 hover:text-brand-800" onClick={() => sendCode()} disabled={busy}>Resend code</button>
                )}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
