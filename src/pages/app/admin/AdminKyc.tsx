import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { OutcomeBadge } from './AdminVideoKyc';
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
        <>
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
        <VideoHistory userId={userId} />
        </>
      )}
    </Modal>
  );
}

const CHECK_LABELS: Record<string, string> = {
  face_live: 'Live face', pan_matches: 'PAN matches', details_confirmed: 'Details confirmed', code_spoken: 'Code read aloud', no_coaching: 'No coaching',
};

function VideoHistory({ userId }: { userId: string }) {
  const q = useQuery({ queryKey: ['admin', 'video-kyc', 'history', userId], queryFn: () => api.get<{ sessions: any[] }>(`/admin/video-kyc/history/${userId}`) });
  const [photo, setPhoto] = useState<Record<string, string>>({});
  const show = useAction(async (id: string) => {
    const r = await api.get<{ image: string }>(`/admin/video-kyc/${id}/photo`);
    setPhoto((p) => ({ ...p, [id]: r.image }));
  });
  return (
    <div className="mt-6 border-t border-ink-100 pt-5">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900"><Video className="size-4 text-brand-600" />Video KYC</h3>
        <Link to="/app/admin/video-kyc" className="text-xs font-medium text-brand-600 hover:underline">Open queue</Link>
      </div>
      {q.isLoading ? <div className="py-4"><Spinner /></div> : !q.data?.sessions.length ? (
        <p className="mt-2 text-sm text-ink-500">No video call yet. The applicant can join from their KYC page.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {q.data.sessions.map((s) => (
            <li key={s.id} className="rounded-xl border border-ink-200 p-3.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-ink-700">{s.adminName ?? '—'} · {dateTime(s.startedAt)}</span>
                <OutcomeBadge outcome={s.outcome} status={s.status} />
              </div>
              {s.reason && <p className="mt-1.5 text-ink-600">{s.reason}</p>}
              {s.checklist && Object.keys(s.checklist).length > 0 && (
                <p className="mt-1.5 text-xs text-ink-500">Checks: {Object.entries(s.checklist).filter(([, v]) => v).map(([k]) => CHECK_LABELS[k] ?? k).join(' · ') || 'none ticked'}</p>
              )}
              {s.faceStats?.samples > 0 && (
                <p className="mt-1 text-xs text-ink-500">AI face check: one face in {s.faceStats.oneFacePct}% of frames · several faces {s.faceStats.multiFacePct}% · avg confidence {s.faceStats.avgConfidencePct}%</p>
              )}
              {s.notes && <p className="mt-1 text-xs text-ink-500">Notes: {s.notes}</p>}
              {s.hasPhoto && (photo[s.id]
                ? <img src={photo[s.id]} alt="Photo captured during video KYC" className="mt-3 max-h-56 rounded-lg" />
                : <Button size="sm" variant="secondary" className="mt-3" loading={show.isPending && show.variables === s.id} onClick={() => show.mutate(s.id)}>View photo</Button>)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
