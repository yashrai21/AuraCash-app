import { Mail } from 'lucide-react';
import { PublicPage } from '../../layout/PublicLayout';
import { useConfig } from '../../lib/queries';
import { Card } from '../../ui';

const faqs = [
  { q: 'Can I borrow and lend from the same account?', a: 'Yes. Every AuraCash account has a borrowing and a lending workspace. Use the Borrow / Lend switch in the sidebar. You cannot make an offer on your own request.' },
  { q: 'Why do I need KYC?', a: 'Both borrowers and lenders must verify their PAN, address and bank account before transacting. This protects both sides and is required for lending between individuals.' },
  { q: 'How is my monthly instalment calculated?', a: 'Instalments are equated monthly instalments on a reducing balance at the lender’s annual rate. You see the exact amount and total repayable before you accept an offer.' },
  { q: 'How do disbursements and repayments work?', a: 'Money moves directly between bank accounts. The payer records the transfer with its UTR or UPI reference; the recipient confirms once it arrives. If it hasn’t arrived, the recipient can mark it as not received with a reason.' },
  { q: 'I lost access to my phone number.', a: 'Sign in with your email, Google or Apple account if one is linked, then change your number from Profile. Otherwise, contact support from the email address on your account.' },
  { q: 'Can I cancel a request?', a: 'You can cancel any time before you accept an offer. After accepting, either party can cancel until the lender records the disbursement.' },
];

export default function Help() {
  const support = useConfig().data?.supportEmail;
  return (
    <PublicPage>
      <h1 className="text-3xl font-semibold text-ink-900 sm:text-4xl">Help & support</h1>
      <p className="mt-3 text-ink-500">Answers to common questions about borrowing and lending on AuraCash.</p>
      <div className="mt-10 divide-y divide-ink-200 border-y border-ink-200">
        {faqs.map((f) => (
          <details key={f.q} className="group py-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-ink-900">
              {f.q}<span className="text-ink-400 transition-transform group-open:rotate-45 text-xl leading-none">+</span>
            </summary>
            <p className="mt-3 leading-relaxed text-ink-600">{f.a}</p>
          </details>
        ))}
      </div>
      <Card className="mt-10 flex items-center gap-4 p-6">
        <div className="flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Mail className="size-5" /></div>
        <div>
          <p className="font-semibold text-ink-900">Still need help?</p>
          {support ? (
            <p className="text-sm text-ink-500">Email <a className="font-medium text-brand-700 hover:underline" href={`mailto:${support}`}>{support}</a>. Include your request or agreement reference.</p>
          ) : (
            <p className="text-sm text-ink-500">Support contact has not been configured for this deployment.</p>
          )}
        </div>
      </Card>
    </PublicPage>
  );
}
