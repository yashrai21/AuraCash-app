import { Link } from 'react-router-dom';
import { Landmark } from 'lucide-react';
import { useAgreements, usePurposeLabel } from '../../lib/queries';
import { date, money, percent } from '../../lib/format';
import { ButtonLink, Card, EmptyState, ErrorState, PageHeader, PageSkeleton, ProgressBar } from '../../ui';
import { AgreementBadge } from './shared';

export default function AgreementsList({ role }: { role: 'borrower' | 'lender' }) {
  const { data, isLoading, error, refetch } = useAgreements(role);
  const purpose = usePurposeLabel();
  const lender = role === 'lender';
  if (isLoading) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  const rows = data ?? [];
  return (
    <>
      <PageHeader eyebrow={lender ? 'Lend' : 'Borrow'} title={lender ? 'Lending agreements' : 'My loans'}
        description={lender ? 'Loans you’ve funded or agreed to fund.' : 'Loans you’ve accepted, with repayment progress.'} />
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={<Landmark />} title={lender ? 'No agreements yet' : 'No loans yet'}
            description={lender ? 'When a borrower accepts your offer, the agreement appears here.' : 'When you accept a lender’s offer, your loan appears here.'}
            action={<ButtonLink size="sm" to={lender ? '/app/lend/marketplace' : '/app/borrow/requests/new'}>{lender ? 'Browse marketplace' : 'Request cash'}</ButtonLink>} />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map((a) => (
            <Link key={a.id} to={`/app/agreements/${a.id}`} className="rounded-2xl border border-ink-200/80 bg-surface p-5 shadow-card transition-all hover:border-brand-200 hover:shadow-pop">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-ink-500">{a.reference} · {purpose(a.purpose)}</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-ink-900 tnum">{money(a.principalPaise)}</p>
                  <p className="text-sm text-ink-500">{lender ? 'to' : 'from'} {a.counterpartyName} · {percent(a.interestRate)} p.a.</p>
                </div>
                <AgreementBadge status={a.status} />
              </div>
              <div className="mt-5">
                <div className="mb-1.5 flex justify-between text-xs text-ink-500">
                  <span>{a.paidInstallments} of {a.tenureMonths} instalments</span>
                  <span className="tnum">{money(a.repaidPaise)} / {money(a.totalRepayablePaise)}</span>
                </div>
                <ProgressBar value={a.repaidPaise} max={a.totalRepayablePaise} label="Repayment progress" />
              </div>
              {a.nextInstallment && a.status === 'active' && (
                <p className={`mt-3 text-xs ${a.nextInstallment.overdue ? 'font-medium text-red-600' : 'text-ink-500'}`}>
                  Next: {money(a.nextInstallment.amountPaise)} {a.nextInstallment.overdue ? 'overdue since' : 'due'} {date(a.nextInstallment.dueDate)}
                </p>
              )}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
