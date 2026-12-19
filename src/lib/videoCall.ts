import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

/**
 * Two-way video call over WebRTC. The browsers connect directly; the AuraCash
 * server only relays connection set-up messages through `${base}/signals`.
 * The admin side places the call (sends the offer); the customer answers.
 */

export type CallState = 'connecting' | 'connected' | 'reconnecting' | 'ended';
interface Signal { id: number; kind: 'ready' | 'offer' | 'answer' | 'ice' | 'bye'; payload: any }

export function useVideoCall(opts: {
  role: 'customer' | 'admin';
  base: string;                       // e.g. /kyc/video/<id> or /admin/video-kyc/<id>
  iceServers: RTCIceServer[];
  localStream: MediaStream | null;
  active: boolean;
  onEnded?: () => void;
  onStatus?: (status: string) => void;
}) {
  const { role, base, iceServers, localStream, active } = opts;
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [state, setState] = useState<CallState>('connecting');
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const cbs = useRef(opts);
  cbs.current = opts;

  const replaceVideoTrack = useCallback(async (track: MediaStreamTrack) => {
    const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
    await sender?.replaceTrack(track);
  }, []);

  useEffect(() => {
    if (!active || !localStream) return;
    let stop = false;
    let cursor = 0;
    let pending: RTCIceCandidateInit[] = [];
    let timer: number | undefined;
    const send = (kind: Signal['kind'], payload?: unknown) => api.post(`${base}/signals`, { kind, payload }).catch(() => {});

    const newPeer = () => {
      pcRef.current?.close();
      pending = [];
      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;
      localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
      pc.onicecandidate = (e) => { if (e.candidate) send('ice', e.candidate.toJSON()); };
      pc.ontrack = (e) => setRemoteStream(e.streams[0] ?? new MediaStream([e.track]));
      pc.onconnectionstatechange = () => {
        if (pc !== pcRef.current) return;
        const s = pc.connectionState;
        if (s === 'connected') setState('connected');
        else if (s === 'disconnected') setState('reconnecting');
        else if (s === 'failed') {
          setState('reconnecting');
          // The caller retries with a fresh connection; the answerer waits for it.
          if (role === 'admin') call();
          else send('ready');
        }
      };
      return pc;
    };

    const call = async () => {
      const pc = newPeer();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await send('offer', pc.localDescription!.toJSON());
    };

    const flushIce = async (pc: RTCPeerConnection) => {
      for (const c of pending) await pc.addIceCandidate(c).catch(() => {});
      pending = [];
    };

    const handle = async (s: Signal) => {
      if (s.kind === 'bye') {
        setState('ended');
        cbs.current.onEnded?.();
        stop = true;
        return;
      }
      if (role === 'admin') {
        if (s.kind === 'ready') { setState('reconnecting'); await call(); }
        else if (s.kind === 'answer' && pcRef.current && pcRef.current.signalingState === 'have-local-offer') {
          await pcRef.current.setRemoteDescription(s.payload);
          await flushIce(pcRef.current);
        }
      } else if (s.kind === 'offer') {
        const pc = newPeer();
        await pc.setRemoteDescription(s.payload);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await send('answer', pc.localDescription!.toJSON());
        await flushIce(pc);
      }
      if (s.kind === 'ice') {
        const pc = pcRef.current;
        if (pc?.remoteDescription) await pc.addIceCandidate(s.payload).catch(() => {});
        else pending.push(s.payload);
      }
    };

    const poll = async () => {
      if (stop) return;
      try {
        const r = await api.get<{ status: string; signals: Signal[]; cursor: number }>(`${base}/signals?after=${cursor}`);
        cursor = r.cursor;
        for (const s of r.signals) { if (!stop) await handle(s); }
        cbs.current.onStatus?.(r.status);
        if (r.status !== 'live' && r.status !== 'waiting') { setState('ended'); stop = true; }
      } catch { /* network blip: keep polling */ }
      if (!stop) timer = window.setTimeout(poll, pcRef.current?.connectionState === 'connected' ? 1500 : 700);
    };

    (async () => {
      try {
        const r = await api.get<{ cursor: number }>(`${base}/signals?after=-1`);
        cursor = r.cursor;
      } catch { /* start from the beginning */ }
      if (stop) return;
      if (role === 'admin') await call(); else await send('ready');
      poll();
    })();

    return () => {
      stop = true;
      window.clearTimeout(timer);
      pcRef.current?.close();
      pcRef.current = null;
    };
  }, [active, localStream, base, role, iceServers]);

  return { remoteStream, state, replaceVideoTrack };
}

/** Camera + microphone with front/back switching (to show the PAN card on a phone). */
export function useCamera(enabled: boolean) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [canFlip, setCanFlip] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let s: MediaStream | null = null;
    let cancelled = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser can’t use the camera. Open AuraCash in Chrome, Safari or Edge.');
      return;
    }
    navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: { echoCancellation: true, noiseSuppression: true },
    }).then(async (ms) => {
      if (cancelled) { ms.getTracks().forEach((t) => t.stop()); return; }
      s = ms;
      setStream(ms);
      setError(null);
      const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      setCanFlip(cams.length > 1);
    }).catch((e: DOMException) => {
      setError(e.name === 'NotAllowedError'
        ? 'Camera or microphone permission was blocked. Allow both in your browser’s site settings, then reload this page.'
        : e.name === 'NotFoundError' ? 'No camera or microphone was found on this device.'
          : 'Couldn’t start the camera. Close other apps using it and try again.');
    });
    return () => { cancelled = true; s?.getTracks().forEach((t) => t.stop()); setStream(null); };
  }, [enabled]);

  /** Switches cameras; returns the new video track so a live call can swap it in. */
  const flip = useCallback(async () => {
    if (!stream) return null;
    const next = facing === 'user' ? 'environment' : 'user';
    const ms = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: next }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    const track = ms.getVideoTracks()[0];
    stream.getVideoTracks().forEach((t) => { stream.removeTrack(t); t.stop(); });
    stream.addTrack(track);
    setFacing(next);
    return track;
  }, [stream, facing]);

  return { stream, error, facing, canFlip, flip };
}

export function useMediaToggles(stream: MediaStream | null) {
  const [micOn, setMic] = useState(true);
  const [camOn, setCam] = useState(true);
  return {
    micOn, camOn,
    toggleMic: () => { const v = !micOn; stream?.getAudioTracks().forEach((t) => { t.enabled = v; }); setMic(v); },
    toggleCam: () => { const v = !camOn; stream?.getVideoTracks().forEach((t) => { t.enabled = v; }); setCam(v); },
  };
}

/** Live microphone level 0–1, so people can see their mic works before joining. */
export function useMicLevel(stream: MediaStream | null) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!stream || !stream.getAudioTracks().length) return;
    const Ctx = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ac: AudioContext = new Ctx();
    const src = ac.createMediaStreamSource(stream);
    const an = ac.createAnalyser();
    an.fftSize = 256;
    src.connect(an);
    const buf = new Uint8Array(an.frequencyBinCount);
    let raf = 0;
    const loop = () => {
      an.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      const n = Math.min(1, peak / 64);
      setLevel((prev) => (Math.abs(prev - n) > 0.05 ? n : prev));
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => { cancelAnimationFrame(raf); ac.close().catch(() => {}); };
  }, [stream]);
  return level;
}
