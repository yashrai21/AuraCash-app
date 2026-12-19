import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Eye, EyeOff, KeyRound, Mail, Smartphone } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useConfig } from '../../lib/queries';
import type { Me } from '../../lib/types';
import { Alert, Button, Field, Input, Segmented, Skeleton } from '../../ui';
import { OtpInput } from '../../ui/OtpInput';
import { Logo } from '../../ui/Logo';
import { ThemeToggle } from '../../ui/ThemeToggle';

const clsxMt = (m: { google: boolean; apple: boolean }) => (m.google || m.apple ? '' : 'mt-8');

const OAUTH_ERRORS: Record<string, string> = {
  google_unavailable: 'Google sign-in is not available right now. Use your mobile number instead.',
  apple_unavailable: 'Apple sign-in is not available right now. Use your mobile number instead.',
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

export function PasswordInput({ id, value, onChange, autoComplete, invalid }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string; invalid?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <Input id={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} required minLength={autoComplete === 'new-password' ? 8 : 1} maxLength={128}
      value={value} onChange={(e) => onChange(e.target.value)} invalid={invalid}
      suffix={
        <button type="button" onClick={() => setShow((v) => !v)} className="rounded p-1 text-ink-400 hover:text-ink-700" aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      } />
  );
}

type View = 'password' | 'otp' | 'reset';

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
  const [view, setView] = useState<View>('password');
  const [pwMode, setPwMode] = useState<'signin' | 'register'>(params.get('mode') === 'register' ? 'register' : 'signin');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const next = params.get('next')?.startsWith('/app') ? params.get('next')! : '/app';

  useEffect(() => {
    if (methods && !methods.phone && methods.email) setChannel('email');
    if (methods && !methods.password && (methods.phone || methods.email)) setView('otp');
  }, [methods]);
  useEffect(() => {
    if (!challenge) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [challenge]);

  const resendIn = challenge ? Math.max(0, Math.ceil((new Date(challenge.resendAvailableAt).getTime() - now) / 1000)) : 0;
  const otpMethods = methods ? [methods.phone && 'sms', methods.email && 'email'].filter(Boolean) as ('sms' | 'email')[] : [];
  const noMethods = methods && !methods.password && !methods.phone && !methods.email && !methods.google && !methods.apple;

  const fail = (err: unknown) => {
    setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    setFields(err instanceof ApiError ? err.fields : {});
  };
  const enter = (user: Me) => {
    qc.setQueryData(['me'], user);
    navigate(user.needsOnboarding ? '/onboarding' : next, { replace: true });
  };

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFields({});
    setBusy(true);
    try {
      const r = pwMode === 'register'
        ? await api.post<{ user: Me }>('/auth/password/register', { fullName, phone, password })
        : await api.post<{ user: Me }>('/auth/password/login', { phone, password });
      enter(r.user);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function startReset(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const c = await api.post<Challenge>('/auth/password/reset/start', { phone });
      setChallenge(c);
      setCode('');
      setPassword('');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function completeReset(e: FormEvent) {
    e.preventDefault();
    if (!challenge) return;
    setError(null);
    setFields({});
    setBusy(true);
    try {
      const r = await api.post<{ user: Me }>('/auth/password/reset/complete', { challengeId: challenge.challengeId, code, password });
      enter(r.user);
    } catch (err) {
      fail(err);
      if (err instanceof ApiError && ['otp_locked', 'otp_expired'].includes(err.code)) setCode('');
    } finally {
      setBusy(false);
    }
  }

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
      enter(r.user);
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
      <aside data-theme="dark" className="relative hidden overflow-hidden panel-strong p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_60%_at_20%_0%,rgb(216_31_38/0.4),transparent_70%)]" aria-hidden />
        <Logo tone="light" className="relative" />
        <div className="relative mt-auto max-w-md">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight">Borrow with clarity.<br />Lend with confidence.</h2>
          <p className="mt-4 text-ink-600">One verified account to borrow, lend and exchange cash. Switch any time.</p>
          <ul className="mt-8 space-y-3 text-sm text-ink-600">
            <li>• Every member is KYC-verified before transacting</li>
            <li>• Swap cash and UPI with verified cash givers nearby</li>
            <li>• Exact monthly instalment shown before you accept</li>
            <li>• Every payment confirmed by both sides</li>
          </ul>
        </div>
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="flex items-center justify-between"><div className="lg:hidden"><Logo /></div><ThemeToggle className="ml-auto" /></div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          {challenge && view === 'reset' ? (
            <>
              <button onClick={() => { setChallenge(null); setError(null); }} className="mb-6 inline-flex items-center gap-1.5 self-start text-sm text-ink-500 hover:text-ink-800">
                <ArrowLeft className="size-4" /> Back
              </button>
              <h1 className="text-2xl font-semibold text-ink-900">Choose a new password</h1>
              <p className="mt-1.5 text-sm text-ink-500">If an account uses <span className="font-medium text-ink-800">{challenge.maskedDestination}</span>, we sent it a 6-digit code.</p>
              {error && <Alert tone="danger" className="mt-6">{error}</Alert>}
              <form className="mt-8 space-y-5" onSubmit={completeReset}>
                <OtpInput value={code} autoFocus invalid={!!fields.code} disabled={busy} onChange={setCode} />
                <Field label="New password" htmlFor="newpw" hint="At least 8 characters. A short phrase is easy to remember and hard to guess." error={fields.password}>
                  <PasswordInput id="newpw" value={password} onChange={setPassword} autoComplete="new-password" invalid={!!fields.password} />
                </Field>
                <Button type="submit" size="lg" className="w-full" loading={busy} disabled={code.length !== 6 || password.length < 8}>Reset password and sign in</Button>
              </form>
              <div className="mt-5 text-center text-sm text-ink-500">
                {resendIn > 0 ? <span>Resend code in <span className="tnum font-medium text-ink-700">{resendIn}s</span></span>
                  : <button className="font-medium text-brand-700 hover:text-brand-800" onClick={() => startReset()} disabled={busy}>Resend code</button>}
              </div>
            </>
          ) : view === 'reset' ? (
            <>
              <button onClick={() => { setView('password'); setError(null); }} className="mb-6 inline-flex items-center gap-1.5 self-start text-sm text-ink-500 hover:text-ink-800">
                <ArrowLeft className="size-4" /> Back to sign in
              </button>
              <h1 className="text-2xl font-semibold text-ink-900">Reset your password</h1>
              <p className="mt-1.5 text-sm text-ink-500">Enter the mobile number on your account. We’ll text you a code.</p>
              {error && <Alert tone="danger" className="mt-6">{error}</Alert>}
              <form className="mt-8" onSubmit={startReset}>
                <Field label="Mobile number" htmlFor="rphone" error={fields.phone}>
                  <Input id="rphone" type="tel" inputMode="tel" autoComplete="tel" required prefix="+91" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
                </Field>
                <Button type="submit" size="lg" className="mt-4 w-full" loading={busy}>Send code</Button>
              </form>
            </>
          ) : !challenge ? (
            <>
              <h1 className="text-2xl font-semibold text-ink-900">{view === 'password' && pwMode === 'register' ? 'Create your account' : 'Welcome to AuraCash'}</h1>
              <p className="mt-1.5 text-sm text-ink-500">
                {view === 'password'
                  ? pwMode === 'register' ? 'Sign up with your mobile number and a password.' : 'Sign in with your mobile number and password.'
                  : 'We’ll send a one-time code. New here? Your account is created when you verify.'}
              </p>

              {error && !Object.keys(fields).length && <Alert tone="danger" className="mt-6">{error}</Alert>}

              {isLoading ? (
                <div className="mt-8 space-y-3"><Skeleton className="h-11" /><Skeleton className="h-11" /><Skeleton className="h-11" /></div>
              ) : noMethods ? (
                <Alert tone="warning" title="Sign-in is not configured" className="mt-6">
                  No sign-in method has been turned on for this site yet. Please check back soon.
                </Alert>
              ) : (
                <>
                  {(methods?.google || methods?.apple) && (
                    <div className="mt-8 grid gap-2.5">
                      {methods.google && (
                        <a href="/api/auth/oauth/google/start" className="flex h-11 items-center justify-center gap-2.5 rounded-xl border border-ink-200 bg-surface text-sm font-medium text-ink-800 shadow-card hover:bg-ink-25">
                          <GoogleIcon /> Continue with Google
                        </a>
                      )}
                      {methods.apple && (
                        <a href="/api/auth/oauth/apple/start" className="flex h-11 items-center justify-center gap-2.5 rounded-xl border border-ink-300 bg-black text-sm font-medium text-white hover:bg-elevated">
                          <AppleIcon /> Continue with Apple
                        </a>
                      )}
                      <div className="my-4 flex items-center gap-3 text-xs text-ink-400"><span className="h-px flex-1 bg-ink-200" />or<span className="h-px flex-1 bg-ink-200" /></div>
                    </div>
                  )}

                  {methods?.password && otpMethods.length > 0 && (
                    <Segmented className={clsxMt(methods) + ' mb-5 w-full'} value={view === 'otp' ? 'otp' : 'password'} ariaLabel="Sign-in method"
                      onChange={(v) => { setView(v); setError(null); setFields({}); }}
                      options={[{ value: 'password', label: <><KeyRound className="size-3.5" />Password</> }, { value: 'otp', label: <><Smartphone className="size-3.5" />One-time code</> }]} />
                  )}

                  {view === 'password' && methods?.password ? (
                    <form onSubmit={submitPassword} className={(methods.google || methods.apple || otpMethods.length) ? 'space-y-4' : 'mt-8 space-y-4'} noValidate>
                      {pwMode === 'register' && (
                        <Field label="Full name" htmlFor="name" error={fields.fullName}>
                          <Input id="name" autoComplete="name" required maxLength={80} placeholder="As on your PAN card" value={fullName} onChange={(e) => setFullName(e.target.value)} invalid={!!fields.fullName} />
                        </Field>
                      )}
                      <Field label="Mobile number" htmlFor="phone" error={fields.phone}>
                        <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" required prefix="+91" placeholder="98765 43210"
                          value={phone} onChange={(e) => setPhone(e.target.value)} invalid={!!fields.phone} />
                      </Field>
                      <Field label="Password" htmlFor="pw" error={fields.password}
                        hint={pwMode === 'register' ? 'At least 8 characters. Don’t reuse a password from another site.' : undefined}>
                        <PasswordInput id="pw" value={password} onChange={setPassword} autoComplete={pwMode === 'register' ? 'new-password' : 'current-password'} invalid={!!fields.password} />
                      </Field>
                      {pwMode === 'signin' && (
                        <div className="-mt-1 text-right text-[13px]">
                          {methods.phone
                            ? <button type="button" className="font-medium text-brand-700 hover:text-brand-800" onClick={() => { setView('reset'); setError(null); setFields({}); }}>Forgot password?</button>
                            : <Link to="/help" className="text-ink-500 hover:text-ink-800">Forgot password? Contact support</Link>}
                        </div>
                      )}
                      <Button type="submit" size="lg" className="w-full" loading={busy}>{pwMode === 'register' ? 'Create account' : 'Sign in'}</Button>
                      <p className="text-center text-sm text-ink-500">
                        {pwMode === 'register' ? 'Already have an account? ' : 'New to AuraCash? '}
                        <button type="button" className="font-medium text-brand-700 hover:text-brand-800"
                          onClick={() => { setPwMode(pwMode === 'register' ? 'signin' : 'register'); setError(null); setFields({}); }}>
                          {pwMode === 'register' ? 'Sign in' : 'Create an account'}
                        </button>
                      </p>
                    </form>
                  ) : otpMethods.length > 0 ? (
                    <form onSubmit={sendCode} className={(methods?.google || methods?.apple || methods?.password) ? '' : 'mt-8'}>
                      {otpMethods.length > 1 && (
                        <Segmented className="mb-4 w-full" value={channel} onChange={(v) => { setChannel(v); setDestination(''); setError(null); }}
                          ariaLabel="Code delivery"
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
                  ) : null}
                </>
              )}
              <p className="mt-8 text-xs leading-relaxed text-ink-400">
                By continuing you agree to AuraCash’s terms and acknowledge the <Link to="/disclosures" className="underline hover:text-ink-600">risk disclosures</Link>.
                Need help getting in? <Link to="/help" className="underline hover:text-ink-600">Contact support</Link>.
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
        <p className="text-center text-xs text-ink-400">
          Admin? <Link to="/admin/signup" className="font-medium text-ink-500 underline hover:text-ink-700">Admin sign up</Link>
        </p>
      </main>
    </div>
  );
}
