import { PublicPage } from '../../layout/PublicLayout';
import { useConfig } from '../../lib/queries';
import { rupees } from '../../lib/format';

export default function Disclosures() {
  const cfg = useConfig().data;
  const p = cfg?.policy;
  const c = cfg?.cashPolicy;
  const sections = [
    {
      h: 'Lending carries risk of loss',
      b: 'Loans made through AuraCash are unsecured. A borrower may repay late or not at all, and you may lose some or all of the money you lend. Only lend money you can afford to lose, and spread your lending across several borrowers.',
    },
    {
      h: 'AuraCash does not hold your money',
      b: 'Disbursements and repayments are transferred directly between members’ bank accounts by UPI, IMPS, NEFT or RTGS. AuraCash records each transfer, which the recipient must confirm. No wallet or account balance is held on the platform, and returns are not guaranteed.',
    },
    {
      h: 'How requests are reviewed',
      b: `Every member completes KYC (PAN, address and bank account) before borrowing or lending. Each cash request is reviewed by our team before it is shown to lenders and stays listed for ${p?.listingDays ?? '—'} days. Review is not a guarantee of creditworthiness.`,
    },
    {
      h: 'Limits and pricing',
      b: p
        ? `Requests range from ${rupees(p.minAmount)} to ${rupees(p.maxAmount)}, with repayment periods of ${p.tenureOptions.join(', ')} months. Lenders set their own annual interest rate, up to a platform cap of ${p.maxInterestRate}% p.a. Instalments are calculated as equated monthly instalments on a reducing balance, and the full schedule is shown before an offer is accepted.`
        : 'Limits are loading…',
    },
    {
      h: 'Cash exchange',
      b: `Cash givers are KYC-verified members, not AuraCash staff or agents. Exchanges${c ? ` of ${rupees(c.minAmount)} to ${rupees(c.maxAmount)}` : ''} happen in person between the two members, and AuraCash never holds the cash or the online payment. Each exchange completes only when the online payment is confirmed by the person who received it and the cash by the person who received it. Only pay or hand over cash at the agreed meeting point, and only after checking your own bank or UPI app. Cash givers set their own fee${c ? `, up to ${c.maxFeePercent}%` : ''}. If something goes wrong, report it in the app straight away so support can review it.`,
    },
    {
      h: 'Regulatory status',
      b: 'Peer-to-peer lending in India is regulated by the Reserve Bank of India under the NBFC–P2P Directions, which include escrow and exposure requirements. The operator of this deployment is responsible for holding the required registration and for these disclosures. Contact support for the operator’s registration details.',
    },
    {
      h: 'Your data',
      b: 'Identity and bank details are encrypted at rest. Your full bank account number is shown only to a counterparty who owes you a payment, and only while that payment is due. Administrators’ access to identity documents is logged.',
    },
  ];
  return (
    <PublicPage>
      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-brand-600">Before you transact</p>
      <h1 className="mt-2 text-3xl font-semibold text-ink-900 sm:text-4xl">Risk & disclosures</h1>
      <p className="mt-3 text-ink-500">Please read these carefully. They explain how AuraCash works and what can go wrong.</p>
      <div className="mt-10 space-y-8">
        {sections.map((s) => (
          <section key={s.h} className="border-t border-ink-200 pt-6">
            <h2 className="text-lg font-semibold text-ink-900">{s.h}</h2>
            <p className="mt-2 leading-relaxed text-ink-600">{s.b}</p>
          </section>
        ))}
      </div>
    </PublicPage>
  );
}
