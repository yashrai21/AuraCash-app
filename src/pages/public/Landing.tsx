import { Link } from 'react-router-dom';
import {
  ArrowLeftRight, ArrowRight, BadgeCheck, CalendarClock, CheckCircle2, FileCheck2, HandCoins, Lock, MapPin, Scale, Search, ShieldCheck, Sparkles, Users,
} from 'lucide-react';
import { PublicFooter, PublicHeader } from '../../layout/PublicLayout';
import { buttonClass } from '../../ui';
import { useConfig } from '../../lib/queries';
import { rupees } from '../../lib/format';

function ProductPreview() {
  // A static illustration of the request screen. Values are an example, labelled as such.
  return (
    <div className="relative mx-auto w-full max-w-md">
      <div className="absolute -inset-8 rounded-[40px] bg-brand-500/20 blur-3xl" aria-hidden />
      <div className="relative rounded-3xl border border-white/10 bg-white/[0.04] p-2 shadow-2xl ring-1 ring-white/10 backdrop-blur">
        <div className="rounded-[20px] bg-surface p-5 text-ink-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-500">Cash request</span>
            <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-500">Example</span>
          </div>
          <p className="mt-3 font-display text-4xl font-semibold tracking-tight tnum">₹25,000</p>
          <p className="mt-1 text-sm text-ink-500">Medical expenses · 6 months</p>
          <div className="mt-5 space-y-2.5">
            {[
              { name: 'Offer A', rate: '14.5%', emi: '₹4,352' },
              { name: 'Offer B', rate: '16.0%', emi: '₹4,363' },
            ].map((o, i) => (
              <div key={o.name} className={`flex items-center justify-between rounded-xl border px-3.5 py-3 ${i === 0 ? 'border-brand-300 bg-brand-50' : 'border-ink-200'}`}>
                <div>
                  <p className="text-sm font-semibold">{o.name}</p>
                  <p className="text-xs text-ink-500">{o.rate} p.a. · verified lender</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold tnum">{o.emi}</p>
                  <p className="text-xs text-ink-500">per month</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 flex h-10 items-center justify-center rounded-xl bg-brand-600 text-sm font-medium text-on-brand">Review & accept offer</div>
        </div>
      </div>
    </div>
  );
}

const borrowerSteps = [
  { icon: <BadgeCheck />, title: 'Verify once', body: 'Sign in with your phone, email, Google or Apple and complete a one-time KYC.' },
  { icon: <FileCheck2 />, title: 'Request cash', body: 'Choose an amount, purpose and repayment period. Our team reviews every request.' },
  { icon: <Scale />, title: 'Compare offers', body: 'Verified lenders bid with their rate. See the exact monthly instalment before you accept.' },
  { icon: <CalendarClock />, title: 'Repay on schedule', body: 'Track each instalment, record payments and build a repayment history.' },
];
const lenderSteps = [
  { icon: <Search />, title: 'Browse reviewed requests', body: 'Filter by amount, tenure and purpose. Every borrower is KYC-verified.' },
  { icon: <HandCoins />, title: 'Make an offer', body: 'Set your own rate within the platform cap. Withdraw any time before it’s accepted.' },
  { icon: <ShieldCheck />, title: 'Fund directly', body: 'Transfer to the borrower’s verified bank account and record the UTR.' },
  { icon: <CheckCircle2 />, title: 'Track repayments', body: 'Confirm each instalment as it arrives and watch your schedule in one place.' },
];
const cashSteps = [
  { icon: <MapPin />, title: 'Find a cash point', body: 'Search verified cash givers by area or pincode. See their fee and limits up front.' },
  { icon: <ArrowLeftRight />, title: 'Swap in person', body: 'Get cash for a UPI payment, or deposit cash and receive it online. Details are shared once they accept.' },
  { icon: <HandCoins />, title: 'Both sides confirm', body: 'The online payment and the cash handover are each confirmed in the app before it completes.' },
];

export function Landing() {
  const { data: cfg } = useConfig();
  const p = cfg?.policy;
  return (
    <div className="min-h-dvh bg-surface">
      {/* Hero */}
      <section data-theme="dark" className="relative overflow-hidden bg-ink-950 text-white">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_0%,rgb(216_31_38/0.35),transparent_70%),radial-gradient(40%_40%_at_0%_100%,rgb(16_185_129/0.12),transparent_70%)]" aria-hidden />
        <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(rgb(255_255_255)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" aria-hidden />
        <PublicHeader dark />
        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pb-24 pt-10 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:pb-32 lg:pt-16">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-ink-700">
              <Sparkles className="size-3.5 text-brand-300" /> One account. Borrow and lend.
            </span>
            <h1 className="mt-6 text-[40px] font-semibold leading-[1.05] tracking-[-0.025em] sm:text-[56px]">
              Personal credit,<br />
              <span className="bg-gradient-to-r from-brand-900 via-brand-700 to-brand-500 bg-clip-text text-transparent">priced by people.</span>
            </h1>
            <p className="mt-6 max-w-lg text-[17px] leading-relaxed text-ink-600">
              AuraCash connects verified borrowers with verified lenders. Request what you need, compare real offers with the exact
              monthly instalment, and track every repayment — or put your savings to work as a lender.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link to="/login" className={buttonClass('primary', 'lg', 'px-6')}>Create your account <ArrowRight className="size-4" /></Link>
              <a href="#how-it-works" className={buttonClass('secondary', 'lg', 'bg-white/5 text-white border-white/15 hover:bg-white/10 hover:border-white/25 shadow-none')}>See how it works</a>
            </div>
            <ul className="mt-10 grid max-w-lg grid-cols-1 gap-3 text-sm text-ink-600 sm:grid-cols-3">
              <li className="flex items-center gap-2"><BadgeCheck className="size-4 text-emerald-400" />KYC on every member</li>
              <li className="flex items-center gap-2"><Lock className="size-4 text-emerald-400" />Encrypted identity data</li>
              <li className="flex items-center gap-2"><Scale className="size-4 text-emerald-400" />Transparent EMI</li>
            </ul>
          </div>
          <ProductPreview />
        </div>
      </section>

      {/* Key terms — pulled from live platform policy */}
      <section className="border-b border-ink-100 bg-surface">
        <div className="mx-auto grid max-w-6xl grid-cols-2 divide-ink-100 px-5 sm:px-8 lg:grid-cols-4 lg:divide-x">
          {[
            { k: 'Request size', v: p ? `${rupees(p.minAmount)} – ${rupees(p.maxAmount)}` : '—' },
            { k: 'Repayment periods', v: p ? `${Math.min(...p.tenureOptions)}–${Math.max(...p.tenureOptions)} months` : '—' },
            { k: 'Interest rate cap', v: p ? `${p.maxInterestRate}% p.a.` : '—' },
            { k: 'Listing window', v: p ? `${p.listingDays} days` : '—' },
          ].map((s) => (
            <div key={s.k} className="py-8 lg:px-8 first:lg:pl-0">
              <p className="text-[13px] text-ink-500">{s.k}</p>
              <p className="mt-1 font-display text-xl font-semibold tracking-tight text-ink-900 tnum">{s.v}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-8 bg-ink-25 py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-brand-600">How it works</p>
            <h2 className="mt-3 text-3xl font-semibold text-ink-900 sm:text-4xl">One account, three ways to use it</h2>
            <p className="mt-4 text-ink-500">Borrow, lend, or swap cash and online money from the same login. Your KYC, history and notifications follow you everywhere.</p>
          </div>
          <div className="mt-14 grid gap-6 lg:grid-cols-3">
            {[
              { title: 'Borrow', tag: 'For borrowers', steps: borrowerSteps, accent: 'bg-brand-600' },
              { title: 'Lend', tag: 'For lenders', steps: lenderSteps, accent: 'bg-emerald-600' },
              { title: 'Cash exchange', tag: 'Cash ⇄ online money', steps: cashSteps, accent: 'bg-amber-500' },
            ].map((col) => (
              <div key={col.title} className="rounded-3xl border border-ink-200 bg-surface p-7 shadow-card sm:p-9">
                <div className="flex items-center gap-3">
                  <span className={`size-2.5 rounded-full ${col.accent}`} />
                  <p className="text-sm font-medium text-ink-500">{col.tag}</p>
                </div>
                <h3 className="mt-2 text-2xl font-semibold text-ink-900">{col.title}</h3>
                <ol className="mt-8 space-y-6">
                  {col.steps.map((s, i) => (
                    <li key={s.title} className="flex gap-4">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-ink-50 text-ink-700 ring-1 ring-ink-200 [&>svg]:size-[18px]">{s.icon}</div>
                      <div>
                        <p className="font-semibold text-ink-900"><span className="mr-2 text-ink-400 tnum">0{i + 1}</span>{s.title}</p>
                        <p className="mt-1 text-sm leading-relaxed text-ink-500">{s.body}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Trust */}
      <section className="bg-surface py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="grid gap-12 lg:grid-cols-[1fr_1.3fr] lg:items-start">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-brand-600">Built for trust</p>
              <h2 className="mt-3 text-3xl font-semibold text-ink-900 sm:text-4xl">Safeguards on every step</h2>
              <p className="mt-4 text-ink-500">Lending between people only works when both sides can rely on the process. These protections are part of the product.</p>
              <Link to="/disclosures" className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-800">Read risk disclosures <ArrowRight className="size-4" /></Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { icon: <BadgeCheck />, t: 'Verified identities', b: 'PAN, address and bank details are reviewed before anyone can borrow or lend.' },
                { icon: <Lock />, t: 'Encrypted at rest', b: 'PAN and bank account numbers are encrypted with AES-256-GCM and shown only when needed.' },
                { icon: <Users />, t: 'Two-sided confirmation', b: 'Every transfer is recorded by the payer and confirmed by the recipient, creating an auditable ledger.' },
                { icon: <ShieldCheck />, t: 'Secure sign-in', b: 'One-time codes, rate-limited attempts and revocable sessions on every device.' },
              ].map((f) => (
                <div key={f.t} className="rounded-2xl border border-ink-200 p-6">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700 [&>svg]:size-[18px]">{f.icon}</div>
                  <p className="mt-4 font-semibold text-ink-900">{f.t}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-500">{f.b}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="px-5 pb-24 sm:px-8">
        <div data-theme="dark" className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-ink-950 px-8 py-14 text-center text-white sm:px-14">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_80%_at_50%_0%,rgb(216_31_38/0.35),transparent_70%)]" aria-hidden />
          <h2 className="relative text-3xl font-semibold sm:text-4xl">Open your AuraCash account</h2>
          <p className="relative mx-auto mt-4 max-w-xl text-ink-600">Sign in takes under a minute. Complete KYC once, then borrow, lend, or both.</p>
          <Link to="/login" className={buttonClass('secondary', 'lg', 'relative mt-8 px-6')}>Get started <ArrowRight className="size-4" /></Link>
        </div>
      </section>

      <PublicFooter />
    </div>
  );
}
