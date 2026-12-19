import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { Camera, CheckCircle2, Clock, RefreshCw, ScanFace, ShieldCheck, Video } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAction } from '../../../lib/queries';
import { useFaceCheck, faceCheckMessage } from '../../../lib/faceCheck';
import { useCamera, useMediaToggles, useVideoCall } from '../../../lib/videoCall';
import { date, dateTime } from '../../../lib/format';
import { occupationLabel } from '../../../lib/labels';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Field, Modal, PageHeader, PageSkeleton, Spinner, Textarea } from '../../../ui';
import { CallControls, CallTimer, ConnectionChip, FaceBadge, Stage, StreamVideo } from '../kyc/CallStage';

const ago = (iso: string) => {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)} min`;
};

/* ─────────── Queue ─────────── */

export function AdminVideoKycQueue() {
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ['admin', 'video-kyc'],
    queryFn: () => api.get<{ queue: any[]; live: any[]; recent: any[] }>('/admin/video-kyc'),
    refetchInterval: 4000,
  });
  const join = useAction((id: string) => api.post(`/admin/video-kyc/${id}/join`).then(() => id), { onSuccess: (id) => navigate(`/app/admin/video-kyc/${id}`) });
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);

  return (
    <>
      <PageHeader eyebrow="Admin" title="Video KYC"
        description="Customers waiting for a live video call. Join a call, check their face and PAN on camera, then approve or reject. Calls are not recorded." />
      {q.isLoading ? <PageSkeleton /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-6">
          <Card>
            <CardHeader title={<span className="flex items-center gap-2">Waiting now {q.data!.queue.length > 0 && <Badge tone="danger">{q.data!.queue.length}</Badge>}</span>}
              description="Only customers with the page open are shown. The list updates every few seconds." />
            {q.data!.queue.length === 0 ? (
              <EmptyState icon={<Video />} title="No one is waiting" description="You’ll get a notification when a customer joins the queue." />
            ) : (
              <ul className="divide-y divide-ink-100">
                {q.data!.queue.map((c, i) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-4 px-5 py-4 sm:px-6">
                    <span className="relative grid size-10 place-items-center rounded-full bg-brand-50 text-brand-600">
                      <Video className="size-5" />{i === 0 && <span className="absolute -right-0.5 -top-0.5 size-3 animate-pulse rounded-full bg-brand-500 ring-2 ring-surface" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink-900">{c.name}</p>
                      <p className="text-xs text-ink-500">{[c.city, c.state].filter(Boolean).join(', ')} · {c.phone ?? '—'} · <Clock className="inline size-3" /> waiting {ago(c.waitingSince)}</p>
                    </div>
                    <Button size="sm" icon={<Video />} loading={join.isPending && join.variables === c.id} onClick={() => join.mutate(c.id)}>Join call</Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {q.data!.live.length > 0 && (
            <Card>
              <CardHeader title="In progress" />
              <ul className="divide-y divide-ink-100">
                {q.data!.live.map((c) => (
                  <li key={c.id} className="flex items-center gap-4 px-5 py-4 sm:px-6">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink-900">{c.name}</p>
                      <p className="text-xs text-ink-500">With {c.mine ? 'you' : c.adminName} · started {dateTime(c.startedAt)}</p>
                    </div>
                    {c.mine ? <Button size="sm" variant="secondary" onClick={() => navigate(`/app/admin/video-kyc/${c.id}`)}>Rejoin</Button> : <Badge tone="info">Live</Badge>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader title="Recent calls" />
            {q.data!.recent.length === 0 ? <EmptyState icon={<ShieldCheck />} title="No calls yet" /> : (
              <ul className="divide-y divide-ink-100">
                {q.data!.recent.map((c) => (
                  <li key={c.id} className="flex items-center gap-4 px-5 py-3.5 sm:px-6">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink-900">{c.name}</p>
                      <p className="truncate text-xs text-ink-500">{c.adminName} · {dateTime(c.endedAt)}{c.reason ? ` · ${c.reason}` : ''}</p>
                    </div>
                    <OutcomeBadge outcome={c.outcome} status={c.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

export function OutcomeBadge({ outcome, status }: { outcome: string | null; status: string }) {
  if (outcome === 'verified') return <Badge tone="success">Approved</Badge>;
  if (outcome === 'rejected') return <Badge tone="danger">Rejected</Badge>;
  if (outcome === 'incomplete') return <Badge tone="warning">Incomplete</Badge>;
  return <Badge tone="neutral">{status === 'cancelled' ? 'Call dropped' : status}</Badge>;
}

/* ─────────── Call ─────────── */

const CHECKS: { key: string; label: (code: string) => string }[] = [
  { key: 'face_live', label: () => 'A live person is on camera — face clearly visible and moving naturally' },
  { key: 'pan_matches', label: () => 'PAN card shown on camera matches the PAN on file and the person’s face' },
  { key: 'details_confirmed', label: () => 'Name and date of birth confirmed verbally' },
  { key: 'code_spoken', label: (code) => `Applicant read the code ${code} aloud correctly` },
  { key: 'no_coaching', label: () => 'No one else is prompting; the applicant answers on their own' },
];

export function AdminVideoKycCall() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'video-kyc', id], queryFn: () => api.get<{ session: any; applicant: any; iceServers: RTCIceServer[] }>(`/admin/video-kyc/${id}`) });
  const [customerGone, setCustomerGone] = useState(false);
  const live = q.data?.session.status === 'live';
  const cam = useCamera(!!live);
  const toggles = useMediaToggles(cam.stream);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const ice = useMemo(() => q.data?.iceServers ?? [], [q.data?.iceServers]);
  const call = useVideoCall({
    role: 'admin', base: `/admin/video-kyc/${id}`, iceServers: ice, localStream: cam.stream, active: !!live && !customerGone,
    onEnded: () => setCustomerGone(true), onStatus: (s) => { if (s !== 'live') setCustomerGone(true); },
  });
  const face = useFaceCheck(remoteVideo, !!call.remoteStream, 500);
  const faceRef = useRef(face);
  faceRef.current = face;
  const [faceSummary, setFaceSummary] = useState(face.summary());
  useEffect(() => { const t = setInterval(() => setFaceSummary(faceRef.current.summary()), 2000); return () => clearInterval(t); }, []);

  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [decision, setDecision] = useState<null | 'rejected' | 'incomplete'>(null);
  const [reason, setReason] = useState('');

  const capture = useAction(async () => {
    const v = remoteVideo.current;
    if (!v || !v.videoWidth) throw new Error('The customer’s video isn’t showing yet.');
    const scale = Math.min(1, 960 / v.videoWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    const image = c.toDataURL('image/jpeg', 0.85);
    await api.post(`/admin/video-kyc/${id}/photo`, { image });
    setPhoto(image);
  }, { success: 'Photo saved to the KYC record' });

  const complete = useAction((body: object) => api.post(`/admin/video-kyc/${id}/complete`, body), {
    success: (_r) => 'Decision recorded',
    invalidate: [['admin']],
    onSuccess: () => { qc.removeQueries({ queryKey: ['admin', 'video-kyc', id] }); navigate('/app/admin/video-kyc'); },
  });
  const allChecked = CHECKS.every((c) => checks[c.key]);
  const hasPhoto = !!photo || !!q.data?.session.hasPhoto;
  const faceStats = () => ({ ...face.summary() });

  if (q.isLoading) return <PageSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { session, applicant: a } = q.data!;

  if (session.status !== 'live') {
    return (
      <>
        <PageHeader eyebrow="Admin" title="Video KYC" back={<Link to="/app/admin/video-kyc" className="text-sm text-ink-500 hover:text-ink-800">← Video KYC queue</Link>} />
        <Alert tone="info" title="This call is no longer active">It has {session.outcome ? `been completed (${session.outcome})` : 'ended'}.</Alert>
      </>
    );
  }

  const m = faceCheckMessage(face);
  const age = a.dateOfBirth ? Math.floor((Date.now() - new Date(a.dateOfBirth).getTime()) / 3.15576e10) : null;

  return (
    <>
      <PageHeader eyebrow="Admin · Video KYC" title={a.legalName ?? a.accountName}
        back={<Link to="/app/admin/video-kyc" className="text-sm text-ink-500 hover:text-ink-800">← Video KYC queue</Link>}
        description={`Member since ${date(a.userSince)} · ${a.phone ?? a.email ?? ''}`} />
      {customerGone && <Alert tone="warning" title="The customer has left the call" className="mb-4">Record the outcome below. If the call dropped, end it as incomplete so they can join again.</Alert>}
      {cam.error && <Alert tone="danger" title="Your camera isn’t available" className="mb-4">{cam.error}</Alert>}

      <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
        <div className="space-y-4">
          <Stage className="aspect-video">
            {call.remoteStream ? <StreamVideo ref={remoteVideo} stream={call.remoteStream} label="Customer video" /> : (
              <div className="grid h-full place-items-center text-center"><div><Spinner className="mx-auto text-white" /><p className="mt-3 text-sm text-white/70">{customerGone ? 'Customer disconnected' : 'Connecting to the customer…'}</p></div></div>
            )}
            <div className="absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent p-4">
              <div className="flex flex-wrap items-center gap-2">
                <ConnectionChip state={customerGone ? 'ended' : call.state} waitingFor="the customer" />
                <span className="rounded-full bg-black/50 px-3 py-1.5 text-xs font-medium backdrop-blur-md"><CallTimer since={session.startedAt} /></span>
              </div>
              {call.remoteStream && <FaceBadge check={face} />}
            </div>
            <div className="absolute bottom-24 right-4 w-32 overflow-hidden rounded-2xl ring-2 ring-white/30 sm:w-44">
              <div className="aspect-video"><StreamVideo stream={cam.stream} muted mirrored label="Your camera" /></div>
            </div>
            <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-t from-black/70 to-transparent p-4">
              <Button size="sm" variant="secondary" icon={<Camera />} loading={capture.isPending} disabled={!call.remoteStream} onClick={() => capture.mutate(undefined)}>
                {hasPhoto ? 'Retake photo' : 'Capture photo'}
              </Button>
              <CallControls micOn={toggles.micOn} camOn={toggles.camOn} onMic={toggles.toggleMic} onCam={toggles.toggleCam}
                onEnd={() => setDecision('incomplete')} endLabel="End call" />
              <span className="hidden w-28 sm:block" />
            </div>
          </Stage>

          <Card className="p-5">
            <div className="flex items-center gap-2">
              <ScanFace className="size-4 text-brand-600" />
              <h2 className="text-sm font-semibold text-ink-900">AI face analysis</h2>
              <span className="ml-auto text-xs text-ink-500">Assists you — the decision is yours</span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Metric label="Right now" value={face.state === 'ready' ? `${face.faces} face${face.faces === 1 ? '' : 's'}` : face.state === 'loading' ? '…' : 'n/a'} tone={m.tone} />
              <Metric label="Confidence" value={face.faces ? `${face.confidence}%` : '—'} />
              <Metric label="Lighting" value={face.lighting ? { dark: 'Too dark', ok: 'Good', bright: 'Too bright' }[face.lighting] : '—'} tone={face.lighting === 'ok' ? 'good' : face.lighting ? 'warn' : 'muted'} />
              <Metric label="One face in frame" value={faceSummary.samples ? `${faceSummary.oneFacePct}% of call` : '—'}
                tone={faceSummary.samples < 5 ? 'muted' : faceSummary.oneFacePct >= 80 ? 'good' : 'warn'} />
            </div>
            {faceSummary.multiFacePct > 10 && <p className="mt-3 text-xs text-amber-700">More than one face appeared in {faceSummary.multiFacePct}% of frames — check that no one is helping the applicant.</p>}
          </Card>

          {(photo || session.hasPhoto) && (
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-ink-900">Captured photo</h2>
              {photo ? <img src={photo} alt="Captured photo of the applicant" className="mt-3 max-h-64 rounded-xl" /> : <p className="mt-2 text-sm text-ink-500">A photo was saved earlier in this call.</p>}
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <p className="text-xs font-medium uppercase tracking-wider text-ink-500">Ask the applicant to read this code</p>
            <p className="mt-1 font-display text-4xl font-semibold tracking-[0.3em] text-ink-900 tnum">{session.spokenCode}</p>
          </Card>
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-ink-900">Details on file</h2>
            <dl className="mt-3 space-y-2.5 text-sm">
              <Row k="Legal name" v={a.legalName} />
              <Row k="Date of birth" v={a.dateOfBirth ? `${date(a.dateOfBirth)}${age !== null ? ` · ${age} yrs` : ''}` : '—'} />
              <Row k="PAN" v={<span className="font-mono text-base font-semibold tracking-wider">{a.pan ?? '—'}</span>} />
              <Row k="Address" v={a.address ?? '—'} />
              <Row k="Occupation" v={a.occupation ? occupationLabel[a.occupation] : '—'} />
              <Row k="Bank account name" v={a.bankAccountHolder ?? '—'} />
            </dl>
          </Card>
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-ink-900">Officer checklist</h2>
            <ul className="mt-3 space-y-2">
              {CHECKS.map((c) => (
                <li key={c.key}>
                  <label className={clsx('flex cursor-pointer gap-3 rounded-xl border p-3 text-sm transition',
                    checks[c.key] ? 'border-emerald-300 bg-emerald-50 text-ink-900' : 'border-ink-200 text-ink-700 hover:border-ink-300')}>
                    <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-emerald-600)]" checked={!!checks[c.key]}
                      onChange={(e) => setChecks((x) => ({ ...x, [c.key]: e.target.checked }))} />
                    <span>{c.label(session.spokenCode)}</span>
                  </label>
                </li>
              ))}
            </ul>
            <Field label="Notes (internal)" htmlFor="notes" optional className="mt-4">
              <Textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything the next reviewer should know" />
            </Field>
            <div className="mt-4 space-y-2">
              <Button className="w-full" size="lg" icon={<CheckCircle2 />} disabled={!allChecked || !hasPhoto} loading={complete.isPending && !decision}
                onClick={() => complete.mutate({ outcome: 'verified', checklist: checks, notes: notes || undefined, faceStats: faceStats() })}>
                Approve KYC
              </Button>
              {(!allChecked || !hasPhoto) && <p className="text-center text-xs text-ink-500">{!hasPhoto ? 'Capture a photo and tick every check to approve.' : 'Tick every check to approve.'}</p>}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="danger" onClick={() => setDecision('rejected')}>Reject…</Button>
                <Button variant="secondary" icon={<RefreshCw />} onClick={() => setDecision('incomplete')}>End, retry later</Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <Modal open={!!decision} onClose={() => setDecision(null)} title={decision === 'rejected' ? 'Reject KYC' : 'End call without a decision'}
        description={decision === 'rejected' ? 'The applicant’s KYC is marked rejected and they see this reason.' : 'Their KYC stays pending and they can join video KYC again. They see this reason.'}
        footer={<>
          <Button variant="secondary" onClick={() => setDecision(null)}>Back</Button>
          <Button variant={decision === 'rejected' ? 'danger' : 'primary'} disabled={reason.trim().length < 5} loading={complete.isPending}
            onClick={() => complete.mutate({ outcome: decision, reason, checklist: checks, notes: notes || undefined, faceStats: faceStats() })}>
            {decision === 'rejected' ? 'Reject KYC' : 'End call'}
          </Button>
        </>}>
        <Field label="Reason" htmlFor="reason">
          <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder={decision === 'rejected' ? 'e.g. The PAN card shown does not match the PAN submitted.' : 'e.g. The video kept freezing; please join from a stronger connection.'} />
        </Field>
      </Modal>
    </>
  );
}

function Metric({ label, value, tone = 'muted' }: { label: string; value: string; tone?: 'good' | 'warn' | 'muted' }) {
  return (
    <div className="rounded-xl border border-ink-200 p-3">
      <p className="text-xs text-ink-500">{label}</p>
      <p className={clsx('mt-1 text-sm font-semibold', tone === 'good' ? 'text-emerald-700' : tone === 'warn' ? 'text-amber-700' : 'text-ink-900')}>{value}</p>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-3">
      <dt className="text-ink-500">{k}</dt>
      <dd className="text-ink-900">{v}</dd>
    </div>
  );
}
