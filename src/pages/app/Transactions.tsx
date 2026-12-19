import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, Receipt } from 'lucide-react';
import { useTransactions } from '../../lib/queries';
import { dateTime, money } from '../../lib/format';
import { Card, EmptyState, ErrorState, PageHeader, PageSkeleton, Segmented } from '../../ui';
import { TxBadge } from './shared';
import { TxActions } from './TxActions';

export default function Transactions() {
  const [role, setRole] = useState<'all' | 'borrower' | 'lender'>('all');
  const { data, isLoading, error, refetch } = useTransactions(role === 'all' ? undefined : role);
  return (
    <>
      <PageHeader title="Transactions" description="Every disbursement and repayment recorded on your agreements. Money moves bank-to-bank; each entry is confirmed by the recipient." />
      <Segmented className="mb-4" value={role} onChange={setRole} ariaLabel="Filter by role"
        options={[{ value: 'all', label: 'All' }, { value: 'borrower', label: 'As borrower' }, { value: 'lender', label: 'As lender' }]} />
      {isLoading ? <PageSkeleton /> : error ? <Card><ErrorState error={error} onRetry={() => refetch()} /></Card> : (
        <Card>
          {data!.length === 0 ? (
            <EmptyState icon={<Receipt />} title="No transactions yet" description="Disbursements and repayments appear here once they’re recorded on an agreement." />
          ) : (
            <ul className="divide-y divide-ink-100">
              {data!.map((t) => (
                <li key={t.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
                  <div className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${t.direction === 'in' ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-100 text-ink-600'}`}>
                    {t.direction === 'in' ? <ArrowDownLeft className="size-[18px]" /> : <ArrowUpRight className="size-[18px]" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink-900">
                      {t.type === 'disbursement' ? (t.direction === 'in' ? 'Loan received from' : 'Loan disbursed to') : (t.direction === 'in' ? `Repayment #${t.installmentSeq} from` : `Repayment #${t.installmentSeq} to`)} {t.counterpartyName}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-500">
                      <Link to={`/app/agreements/${t.agreementId}`} className="hover:text-brand-700">{t.agreementReference}</Link> · {t.reference} · {t.paymentMethod.toUpperCase()} {t.externalRef} · {dateTime(t.createdAt)}
                    </p>
                    {t.rejectionReason && <p className="mt-1 text-xs text-red-600">Disputed: “{t.rejectionReason}”</p>}
                  </div>
                  <div className="flex items-center gap-4 sm:flex-col sm:items-end sm:gap-1">
                    <p className={`text-sm font-semibold tnum ${t.direction === 'in' ? 'text-emerald-700' : 'text-ink-900'}`}>{t.direction === 'in' ? '+' : '−'}{money(t.amountPaise)}</p>
                    <TxBadge status={t.status} />
                  </div>
                  {t.awaitingMyConfirmation && <div className="sm:ml-2"><TxActions tx={t} /></div>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
