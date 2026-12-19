import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Users } from 'lucide-react';
import { api } from '../../../lib/api';
import { date, relative } from '../../../lib/format';
import { kycStatus } from '../../../lib/labels';
import { Badge, Card, EmptyState, ErrorState, Input, PageHeader, PageSkeleton } from '../../../ui';

export default function AdminUsers() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const res = useQuery({ queryKey: ['admin', 'users', term], queryFn: () => api.get<{ users: any[] }>(`/admin/users?q=${encodeURIComponent(term)}`), placeholderData: (p) => p });
  return (
    <>
      <PageHeader eyebrow="Admin" title="Members" description="Search by name, email or phone." />
      <form className="mb-4 max-w-md" onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }}>
        <Input prefix={<Search className="size-4" />} placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <Card>
        {res.isLoading ? <PageSkeleton /> : res.error ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : res.data!.users.length === 0 ? (
          <EmptyState icon={<Users />} title="No members found" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-ink-100 text-left text-xs text-ink-500">
                <th className="px-5 py-3 font-medium sm:px-6">Member</th><th className="px-3 py-3 font-medium">KYC</th><th className="px-3 py-3 font-medium">Roles</th>
                <th className="hidden px-3 py-3 font-medium md:table-cell">Joined</th><th className="hidden px-5 py-3 font-medium md:table-cell sm:px-6">Last sign-in</th>
              </tr></thead>
              <tbody className="divide-y divide-ink-100">
                {res.data!.users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-5 py-3 sm:px-6"><p className="font-medium text-ink-900">{u.fullName ?? '—'}</p><p className="text-xs text-ink-500">{[u.phone, u.email].filter(Boolean).join(' · ')}</p></td>
                    <td className="px-3 py-3"><Badge tone={kycStatus[u.kycStatus as keyof typeof kycStatus].tone}>{kycStatus[u.kycStatus as keyof typeof kycStatus].label}</Badge></td>
                    <td className="px-3 py-3 text-xs text-ink-600">Borrower{u.lenderEnabled && ' · Lender'}{u.isAdmin && ' · Admin'}{u.status !== 'active' && <span className="text-red-600"> · {u.status}</span>}</td>
                    <td className="hidden px-3 py-3 text-ink-500 md:table-cell">{date(u.createdAt)}</td>
                    <td className="hidden px-5 py-3 text-ink-500 md:table-cell sm:px-6">{u.lastLoginAt ? relative(u.lastLoginAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
