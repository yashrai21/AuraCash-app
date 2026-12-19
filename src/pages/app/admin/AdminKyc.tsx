import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAction } from '../../../lib/queries';
import { date, dateTime, money } from '../../../lib/format';
import { occupationLabel } from '../../../lib/labels';
import { Button, Card, DescriptionList, EmptyState, ErrorState, Field, Modal, PageHeader, PageSkeleton, Segmented, Textarea, Spinner } from '../../../ui';

export default function AdminKyc() {
  const [status, setStatus] = useState<'pending' | 'verified' | 'rejected'>('pending');
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['admin', 'kyc', status], queryFn: () => api.get<{ items: any[] }>(`/admin/kyc?status=${status}`) });
  return (
    <>
      <PageHeader eyebrow="Admin" title="KYC queue" description="Verify identity, address and bank details. Opening a submission is recorded in the audit log." />
      <Segmented className="mb-4" value={status} onChange={setStatus} options={[{ value: 'pending', label: 'Pending' }, { value: 'verified', label: 'Verified' }, { value: 'rejected', label: 'Rejected' }]} />
      <Card>
        {q.isLoading ? <PageSkeleton /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.items.length === 0 ? (
          <EmptyState icon={<ShieldCheck />} title="Nothing in this queue" />
        ) : (
          <ul className="divide-y divide-ink-100">
            {q.data!.items.map((k) => (
              <li key={k.userId} className="flex items-center gap-4 px-5 py-4 sm:px-6">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-900">{k.legalName}</p>
                  <p className="text-xs text-ink-500">{k.city}, {k.state} · {occupationLabel[k.occupation]} · {k.phone ?? k.email} · submitted {dateTime(k.submittedAt)}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setOpen(k.userId)}>{status === 'pending' ? 'Review' : 'View'}</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {open && <Review userId={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Review({ userId, onClose }: { userId: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['admin', 'kyc', 'item', userId], queryFn: () => api.get<{ kyc: any }>(`/admin/kyc/${userId}`) });
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const decide = useAction((body: object) => api.post(`/admin/kyc/${userId}/decision`, body), { success: 'Decision recorded', invalidate: [['admin']], onSuccess: onClose });
  const k = q.data?.kyc;
  return (
    <Modal open onClose={onClose} size="lg" title="KYC submission" description={k ? `${k.accountName ?? k.legalName} · member since ${date(k.userSince)}` : undefined}
      footer={k?.status === 'pending' && (rejecting ? (
        <>
          <Button variant="secondary" onClick={() => setRejecting(false)}>Back</Button>
          <Button variant="danger" disabled={reason.trim().length < 5} loading={decide.isPending} onClick={() => decide.mutate({ decision: 'reject', reason })}>Reject submission</Button>
        </>
      ) : (
        <>
          <Button variant="danger" onClick={() => setRejecting(true)}>Reject…</Button>
          <Button loading={decide.isPending} onClick={() => decide.mutate({ decision: 'verify' })}>Mark verified</Button>
        </>
      ))}>
      {!k ? <div className="flex justify-center py-10"><Spinner /></div> : rejecting ? (
        <Field label="Reason (sent to the applicant)" htmlFor="r"><Textarea id="r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Name on PAN doesn’t match the bank account holder." /></Field>
      ) : (
        <DescriptionList items={[
          { label: 'Legal name', value: k.legalName },
          { label: 'Date of birth', value: date(k.dateOfBirth) },
          { label: 'PAN', value: <span className="font-mono">{k.pan}</span> },
          { label: 'Address', value: `${k.addressLine}, ${k.city}, ${k.state} ${k.pincode}` },
          { label: 'Occupation', value: occupationLabel[k.occupation] },
          { label: 'Monthly income', value: money(k.monthlyIncomePaise) },
          { label: 'Bank account', value: <span className="font-mono">{k.bankAccountHolder} · {k.bankAccountNumber} · {k.bankIfsc}</span> },
          { label: 'Contact', value: [k.phone, k.email].filter(Boolean).join(' · ') },
          ...(k.rejectionReason ? [{ label: 'Rejection reason', value: k.rejectionReason }] : []),
        ]} />
      )}
    </Modal>
  );
}
