import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { BadgeCheck, CheckCircle2, Circle, CreditCard, Lightbulb, Lock, ShieldCheck, UserRound, Video } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAction } from '../../../lib/queries';
import { useFaceCheck } from '../../../lib/faceCheck';
import { useCamera, useMediaToggles, useMicLevel, useVideoCall } from '../../../lib/videoCall';
import { Alert, Button, ButtonLink, Card, ErrorState, PageHeader, PageSkeleton, Spinner } from '../../../ui';
import { CallControls, CallTimer, ConnectionChip, FaceBadge, Stage, StreamVideo } from './CallStage';

interface VideoSession {
  id: string; status: 'waiting' | 'live' | 'completed' | 'cancelled' | 'missed'; spokenCode: string | null; position: number | null;
  officerName: string | null; outcome: 'verified' | 'rejected' | 'incomplete' | null; outcomeReason: string | null;
  createdAt: string; startedAt: string | null; endedAt: string | null;
}
interface VideoKycResponse { kycStatus: 'not_started' | 'pending' | 'verified' | 'rejected'; session: VideoSession | null; iceServers: RTCIceServer[] }

export default function VideoKyc() {
  const q = useQuery({ queryKey: ['kyc', 'video'], queryFn: () => api.get<VideoKycResponse>('/kyc/video') });
  if (q.isLoading) return <PageSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { kycStatus, session } = q.data!;
  const active = session && (session.status === 'waiting' || session.status === 'live');

  return (
    <>
      <PageHeader back={<Link to="/app/kyc" className="text-sm text-ink-500 hover:text-ink-800">← KYC verification</Link>}
        eyebrow="Identity" title="Video KYC"
        description="A short live video call with an AuraCash KYC officer to confirm it’s really you. It takes about 3–5 minutes." />
      {kycStatus === 'not_started' && (
        <Alert tone="warning" title="Fill in your KYC details first" action={<ButtonLink to="/app/kyc" size="sm">Go to KYC form</ButtonLink>}>
          The officer checks your PAN, name and date of birth against what you submit.
        </Alert>
      )}
      {kycStatus === 'rejected' && (
        <Alert tone="danger" title="Your KYC needs attention" action={<ButtonLink to="/app/kyc" size="sm">Update details</ButtonLink>}>
          {session?.outcomeReason ?? 'Update and resubmit your KYC details, then join video KYC again.'}
        </Alert>
      )}
      {kycStatus === 'verified' && (
        <Alert tone="success" title="Your identity is verified" action={<ButtonLink to="/app" size="sm" variant="secondary">Go to dashboard</ButtonLink>}>
          {session?.outcome === 'verified' ? 'Your video KYC was approved.' : 'No video call is needed.'}
        </Alert>
      )}
      {kycStatus === 'pending' && (active
        ? <ActiveCall key={session!.id} session={session!} iceServers={q.data!.iceServers} />
        : <Setup last={session} />)}
    </>
  );
}

/* ─────────── Before joining ─────────── */

function Setup({ last }: { last: VideoSession | null }) {
  const qc = useQueryClient();
  const cam = useCamera(true);
  const video = useRef<HTMLVideoElement>(null);
  const face = useFaceCheck(video, !!cam.stream);
  const mic = useMicLevel(cam.stream);
  const [heardMic, setHeardMic] = useState(false);
  const [consent, setConsent] = useState(false);
  useEffect(() => { if (mic > 0.12) setHeardMic(true); }, [mic]);
  const join = useAction(() => api.post('/kyc/video'), { onSuccess: () => qc.invalidateQueries({ queryKey: ['kyc', 'video'] }) });

  const checks = [
    { ok: !!cam.stream, label: 'Camera working', icon: <Video /> },
    { ok: heardMic, label: heardMic ? 'Microphone working' : 'Say something to test your microphone', icon: <Circle />, meter: true },
    { ok: face.state === 'ready' ? face.faces === 1 : face.state === 'unavailable' ? null : false, label: face.state === 'unavailable' ? 'Face check unavailable — the officer will check on the call' : 'Only your face in view', icon: <UserRound /> },
    { ok: face.state === 'ready' ? face.lighting === 'ok' && face.faces >= 1 : null, label: 'Good lighting on your face', icon: <Lightbulb /> },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
      <div className="space-y-4">
        {last?.status === 'completed' && last.outcome === 'incomplete' && (
          <Alert tone="warning" title="Your last call ended before it was complete">{last.outcomeReason} You can join again.</Alert>
        )}
        {last?.status === 'missed' && <Alert tone="info" title="You left the queue">Join again whenever you’re ready.</Alert>}
        {last?.status === 'cancelled' && <Alert tone="info" title="Your last call ended">{last.outcomeReason ?? 'Join again whenever you’re ready.'}</Alert>}
        <Stage className="aspect-[4/3] sm:aspect-video">
          {cam.error ? (
            <div className="grid h-full place-items-center p-8 text-center">
              <div><Video className="mx-auto size-8 text-white/60" /><p className="mt-3 max-w-sm text-sm text-white/80">{cam.error}</p></div>
            </div>
          ) : cam.stream ? (
            <StreamVideo ref={video} stream={cam.stream} muted mirrored label="Your camera preview" />
          ) : (
            <div className="grid h-full place-items-center"><div className="text-center"><Spinner className="mx-auto text-white" /><p className="mt-3 text-sm text-white/70">Allow camera and microphone access…</p></div></div>
          )}
          {cam.stream && (
            <>
              <FaceGuide good={face.state === 'ready' && face.faces === 1 && face.centered} />
              <div className="absolute inset-x-0 top-0 flex justify-between p-4"><FaceBadge check={face} /></div>
              <div className="absolute bottom-4 left-4 flex items-center gap-2 rounded-full bg-black/50 px-3 py-1.5 text-xs text-white backdrop-blur-md">
                <span className="opacity-70">Mic</span>
                <span className="flex h-3 items-end gap-0.5">{[0.1, 0.25, 0.4, 0.6, 0.8].map((t) => (
                  <span key={t} className={clsx('w-1 rounded-sm transition-all', mic > t ? 'bg-emerald-400' : 'bg-white/25')} style={{ height: `${30 + t * 70}%` }} />
                ))}</span>
              </div>
            </>
          )}
        </Stage>
        <p className="flex items-center gap-1.5 text-xs text-ink-500"><Lock className="size-3.5" /> The face check runs on your device. The call is not recorded; the officer may take one photo, stored encrypted.</p>
      </div>

      <div className="space-y-4">
        <Card className="p-6">
          <h2 className="text-base font-semibold text-ink-900">Ready check</h2>
          <ul className="mt-4 space-y-3">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center gap-3 text-sm">
                {c.ok === true ? <CheckCircle2 className="size-5 shrink-0 text-emerald-600" /> : c.ok === null ? <Circle className="size-5 shrink-0 text-ink-300" /> : <Circle className="size-5 shrink-0 text-amber-500" />}
                <span className={c.ok ? 'text-ink-800' : 'text-ink-600'}>{c.label}</span>
              </li>
            ))}
          </ul>
          <h3 className="mt-6 text-sm font-semibold text-ink-900">Keep ready</h3>
          <ul className="mt-3 space-y-2.5 text-sm text-ink-600">
            <li className="flex gap-2.5"><CreditCard className="mt-0.5 size-4 shrink-0 text-brand-600" />Your original PAN card — you’ll show it to the camera</li>
            <li className="flex gap-2.5"><Lightbulb className="mt-0.5 size-4 shrink-0 text-brand-600" />A quiet, well-lit place, with no one else in view</li>
            <li className="flex gap-2.5"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-600" />Keep this page open until the officer joins</li>
          </ul>
          <label className="mt-6 flex cursor-pointer gap-3 rounded-xl border border-ink-200 bg-ink-25 p-3.5 text-sm text-ink-700">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-brand-600)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>I agree to a live video call with an AuraCash KYC officer, who may take a photo of me and my PAN card to verify my identity.</span>
          </label>
          <Button className="mt-4 w-full" size="lg" disabled={!consent || !cam.stream} loading={join.isPending} onClick={() => join.mutate(undefined)} icon={<Video />}>
            Join video KYC
          </Button>
          {!cam.stream && !cam.error && <p className="mt-2 text-center text-xs text-ink-500">Waiting for camera permission…</p>}
        </Card>
      </div>
    </div>
  );
}

function FaceGuide({ good }: { good: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
      <div className={clsx('h-[62%] aspect-[3/4] rounded-[50%] border-2 border-dashed transition-colors', good ? 'border-emerald-400/80' : 'border-white/40')} />
    </div>
  );
}

/* ─────────── Waiting room and live call ─────────── */

function ActiveCall({ session, iceServers }: { session: VideoSession; iceServers: RTCIceServer[] }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState(session.status);
  const cam = useCamera(true);
  const toggles = useMediaToggles(cam.stream);
  const selfVideo = useRef<HTMLVideoElement>(null);
  const face = useFaceCheck(selfVideo, !!cam.stream, 900);
  const refresh = () => qc.invalidateQueries({ queryKey: ['kyc', 'video'] });
  const ice = useMemo(() => iceServers, [iceServers]);

  // While waiting: tell the server we're still here and watch for the officer joining.
  useEffect(() => {
    if (status !== 'waiting') return;
    let t: number;
    const tick = async () => {
      try {
        const r = await api.get<{ status: VideoSession['status'] }>(`/kyc/video/${session.id}/signals?after=-1`);
        if (r.status !== 'waiting') { setStatus(r.status); refresh(); return; }
        qc.invalidateQueries({ queryKey: ['kyc', 'video'] });
      } catch { /* retry */ }
      t = window.setTimeout(tick, 3000);
    };
    tick();
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, session.id]);

  const call = useVideoCall({
    role: 'customer', base: `/kyc/video/${session.id}`, iceServers: ice, localStream: cam.stream, active: status === 'live',
    onEnded: refresh, onStatus: (s) => { if (s !== 'live') refresh(); },
  });

  useEffect(() => {
    if (status !== 'live') return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  const leave = useAction(() => api.post(`/kyc/video/${session.id}/leave`), { onSuccess: refresh });
  const end = () => { if (status === 'waiting' || window.confirm('Leave the video KYC call? You can join again later.')) leave.mutate(undefined); };
  const flip = async () => { const t = await cam.flip(); if (t) await call.replaceVideoTrack(t); };
  const officer = session.officerName ? `${session.officerName}, KYC officer` : 'the KYC officer';

  if (status === 'waiting') {
    return (
      <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <Stage className="aspect-[4/3] sm:aspect-video">
          <StreamVideo ref={selfVideo} stream={cam.stream} muted mirrored label="Your camera" />
          <div className="absolute inset-0 grid place-items-center bg-black/45 p-6">
            <div className="text-center">
              <div className="relative mx-auto grid size-16 place-items-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-brand-500/30" />
                <span className="relative grid size-14 place-items-center rounded-full bg-brand-600"><Video className="size-6" /></span>
              </div>
              <p className="mt-5 text-lg font-semibold">Waiting for a KYC officer</p>
              <p className="mt-1 text-sm text-white/75">{session.position && session.position > 1 ? `${session.position - 1} ${session.position === 2 ? 'person' : 'people'} ahead of you` : 'You’re next in line'}</p>
            </div>
          </div>
          <div className="absolute inset-x-0 top-0 p-4"><FaceBadge check={face} /></div>
        </Stage>
        <Card className="p-6">
          <h2 className="text-base font-semibold text-ink-900">You’re in the queue</h2>
          <p className="mt-2 text-sm text-ink-600">An officer will join this call. Keep this page open — if you close it, you’ll leave the queue.</p>
          <div className="mt-5 rounded-2xl border border-brand-200 bg-brand-50 p-4">
            <p className="text-xs font-medium uppercase tracking-wider text-brand-700">Your verification code</p>
            <p className="mt-1 font-display text-3xl font-semibold tracking-[0.3em] text-ink-900 tnum">{session.spokenCode}</p>
            <p className="mt-1 text-xs text-ink-600">Read this aloud when the officer asks.</p>
          </div>
          <Button variant="secondary" className="mt-5 w-full" loading={leave.isPending} onClick={end}>Leave queue</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
      <Stage className="aspect-[3/4] sm:aspect-video">
        {call.remoteStream ? (
          <StreamVideo stream={call.remoteStream} label="KYC officer’s video" />
        ) : (
          <div className="grid h-full place-items-center text-center"><div><Spinner className="mx-auto text-white" /><p className="mt-3 text-sm text-white/70">Connecting to {officer}…</p></div></div>
        )}
        <div className="absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent p-4">
          <div className="flex flex-wrap items-center gap-2">
            <ConnectionChip state={call.state} waitingFor={officer} />
            <span className="rounded-full bg-black/50 px-3 py-1.5 text-xs font-medium backdrop-blur-md">
              <BadgeCheck className="mr-1 inline size-3.5 text-emerald-300" />{session.officerName ?? 'Officer'} · AuraCash KYC officer · <CallTimer since={session.startedAt} />
            </span>
            <span className="rounded-full bg-black/75 px-3 py-1.5 text-xs font-medium xl:hidden">Your code <span className="ml-1 font-semibold tracking-[0.2em] tnum">{session.spokenCode}</span></span>
          </div>
        </div>
        <div className="absolute bottom-24 right-4 w-28 overflow-hidden rounded-2xl ring-2 ring-white/30 sm:bottom-24 sm:w-44">
          <div className="aspect-[3/4] sm:aspect-video">
            <StreamVideo ref={selfVideo} stream={cam.stream} muted mirrored={cam.facing === 'user'} label="Your camera" />
          </div>
        </div>
        <div className="absolute bottom-24 left-4 hidden sm:block"><FaceBadge check={face} label="You" /></div>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4">
          <CallControls micOn={toggles.micOn} camOn={toggles.camOn} onMic={toggles.toggleMic} onCam={toggles.toggleCam} onFlip={cam.canFlip ? flip : undefined} onEnd={end} />
        </div>
      </Stage>

      <div className="space-y-4">
        <Card className="p-6">
          <p className="text-xs font-medium uppercase tracking-wider text-brand-600">Your verification code</p>
          <p className="mt-1 font-display text-4xl font-semibold tracking-[0.3em] text-ink-900 tnum">{session.spokenCode}</p>
          <p className="mt-1 text-sm text-ink-600">Read it aloud when the officer asks.</p>
        </Card>
        <Card className="p-6">
          <h2 className="text-base font-semibold text-ink-900">During the call</h2>
          <ol className="mt-3 space-y-3 text-sm text-ink-600">
            <li className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink-100 text-xs font-semibold text-ink-700">1</span>Look at the camera so the officer can see your face clearly.</li>
            <li className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink-100 text-xs font-semibold text-ink-700">2</span>Hold your PAN card close to the camera{cam.canFlip ? ' — tap the switch-camera button to use your back camera' : ''}.</li>
            <li className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink-100 text-xs font-semibold text-ink-700">3</span>Confirm your name and date of birth, and read your code aloud.</li>
          </ol>
          <p className="mt-4 rounded-xl bg-ink-50 p-3 text-xs text-ink-500">The officer may take one photo for your KYC record. The call itself is not recorded. AuraCash staff will never ask for your OTP, password or UPI PIN.</p>
        </Card>
      </div>
    </div>
  );
}
