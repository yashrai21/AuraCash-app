import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Camera, CameraOff, Mic, MicOff, PhoneOff, ScanFace, SwitchCamera } from 'lucide-react';
import { faceCheckMessage, type FaceCheck } from '../../../lib/faceCheck';
import type { CallState } from '../../../lib/videoCall';

/** A <video> that plays a MediaStream. */
export const StreamVideo = forwardRef<HTMLVideoElement, { stream: MediaStream | null; muted?: boolean; mirrored?: boolean; className?: string; label: string }>(
  function StreamVideo({ stream, muted, mirrored, className, label }, ref) {
    const inner = useRef<HTMLVideoElement>(null);
    useImperativeHandle(ref, () => inner.current!, []);
    useEffect(() => {
      const v = inner.current;
      if (!v) return;
      if (v.srcObject !== stream) v.srcObject = stream;
      if (stream) v.play().catch(() => {});
    }, [stream]);
    return (
      <video ref={inner} autoPlay playsInline muted={muted} aria-label={label}
        className={clsx('h-full w-full bg-black object-cover', mirrored && '-scale-x-100', className)} />
    );
  },
);

export function FaceBadge({ check, label = 'AI face check', className }: { check: FaceCheck; label?: string; className?: string }) {
  const m = faceCheckMessage(check);
  return (
    <div role="status" className={clsx('inline-flex items-center gap-2 rounded-full bg-black/75 px-3 py-1.5 text-xs font-medium text-white ring-1 backdrop-blur-md',
      m.tone === 'good' ? 'ring-emerald-400/60' : m.tone === 'warn' ? 'ring-amber-400/60' : 'ring-white/20', className)}>
      <ScanFace className={clsx('size-3.5 shrink-0', m.tone === 'good' ? 'text-emerald-400' : m.tone === 'warn' ? 'text-amber-400' : 'text-white/70')} />
      <span><span className="text-white/65">{label}:</span> {m.text}</span>
    </div>
  );
}

export function CallTimer({ since }: { since: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (!since) return null;
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  return <span className="tnum">{String(Math.floor(s / 60)).padStart(2, '0')}:{String(s % 60).padStart(2, '0')}</span>;
}

export function ConnectionChip({ state, waitingFor }: { state: CallState; waitingFor: string }) {
  const map: Record<CallState, [string, string]> = {
    connecting: [`Connecting to ${waitingFor}…`, 'bg-amber-400'],
    connected: ['Live', 'bg-emerald-400'],
    reconnecting: ['Reconnecting…', 'bg-amber-400'],
    ended: ['Call ended', 'bg-ink-400'],
  };
  const [text, dot] = map[state];
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-black/50 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md">
      <span className={clsx('size-2 rounded-full', dot, state === 'connected' && 'animate-pulse')} /> {text}
    </span>
  );
}

function RoundButton({ on, onClick, label, children, danger }: { on?: boolean; onClick: () => void; label: string; children: ReactNode; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className={clsx('grid size-12 place-items-center rounded-full transition [&>svg]:size-5',
        danger ? 'bg-brand-600 text-white hover:bg-brand-500' : on === false ? 'bg-white text-ink-950 hover:bg-white/90' : 'bg-white/15 text-white hover:bg-white/25')}>
      {children}
    </button>
  );
}

export function CallControls({ micOn, camOn, onMic, onCam, onFlip, onEnd, endLabel = 'Leave call' }: {
  micOn: boolean; camOn: boolean; onMic: () => void; onCam: () => void; onFlip?: () => void; onEnd: () => void; endLabel?: string;
}) {
  return (
    <div className="flex items-center justify-center gap-3">
      <RoundButton on={micOn} onClick={onMic} label={micOn ? 'Mute microphone' : 'Unmute microphone'}>{micOn ? <Mic /> : <MicOff />}</RoundButton>
      <RoundButton on={camOn} onClick={onCam} label={camOn ? 'Turn camera off' : 'Turn camera on'}>{camOn ? <Camera /> : <CameraOff />}</RoundButton>
      {onFlip && <RoundButton onClick={onFlip} label="Switch camera"><SwitchCamera /></RoundButton>}
      <RoundButton danger onClick={onEnd} label={endLabel}><PhoneOff /></RoundButton>
    </div>
  );
}

/** Black call frame used on both sides; stays dark in light mode like any video app. */
export function Stage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div data-theme="dark" className={clsx('relative overflow-hidden rounded-3xl bg-black text-white shadow-pop ring-1 ring-white/10', className)}>
      {children}
    </div>
  );
}
