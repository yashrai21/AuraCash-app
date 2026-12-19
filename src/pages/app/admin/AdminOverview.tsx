import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Banknote, Inbox, Scale, ShieldCheck, Store, Users } from 'lucide-react';
import { api } from '../../../lib/api';
import { money } from '../../../lib/format';
import { Card, ErrorState, PageHeader, PageSkeleton, Stat } from '../../../ui';

export default function AdminOverview() {
  const q = useQuery({ queryKey: ['admin', 'overview'], queryFn: () => api.get<any>('/admin/overview') });
  if (q.isLoading) return <PageSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <>
      <PageHeader eyebrow="Admin" title="Operations" description="Live platform figures from the database." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Members" value={d.users} sub={`${d.kycVerified} KYC-verified`} icon={<Users />} />
        <Stat label="Live listings" value={d.liveListings} icon={<Store />} />
        <Stat label="Active loans" value={d.activeLoans} sub={d.overdueInstallments ? `${d.overdueInstallments} overdue instalments` : 'None overdue'} icon={<AlertTriangle />} />
        <Stat label="Confirmed disbursed" value={money(d.disbursedPaise)} sub={`${money(d.repaidPaise)} repaid`} icon={<Banknote />} />
        <Stat label="Active cash points" value={d.cashPoints} icon={<Store />} />
        <Stat label="Cash exchanged" value={money(d.cashVolumePaise)} sub={`${d.cashCompleted} completed exchanges`} icon={<Banknote />} />
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {[
          { to: '/app/admin/kyc', icon: <ShieldCheck className="size-5" />, t: 'KYC queue', n: d.kycPending, b: 'submissions waiting for review' },
          { to: '/app/admin/requests', icon: <Inbox className="size-5" />, t: 'Request review', n: d.requestsToReview, b: 'loan requests waiting for a decision' },
          { to: '/app/admin/cash', icon: <Scale className="size-5" />, t: 'Cash disputes', n: d.cashDisputes, b: 'cash exchanges waiting for a decision' },
        ].map((x) => (
          <Link key={x.to} to={x.to}>
            <Card className="flex items-center gap-4 p-5 transition-all hover:border-brand-200 hover:shadow-pop">
              <span className="flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700">{x.icon}</span>
              <div className="flex-1"><p className="font-semibold text-ink-900">{x.t}</p><p className="text-sm text-ink-500"><span className="font-semibold text-ink-900 tnum">{x.n}</span> {x.b}</p></div>
              <span className="text-brand-700">→</span>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
