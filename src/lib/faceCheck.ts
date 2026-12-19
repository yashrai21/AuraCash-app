import { useEffect, useRef, useState, type RefObject } from 'react';
import type { FaceDetector } from '@mediapipe/tasks-vision';

/**
 * Automated face check for video KYC. It runs in the browser with an on-device
 * face-detection model (MediaPipe BlazeFace); no image leaves the device for it.
 * It assists the person on the call — it never makes the KYC decision.
 */

let detectorPromise: Promise<FaceDetector> | null = null;

function loadDetector() {
  detectorPromise ??= (async () => {
    const { FaceDetector, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks('/mediapipe');
    const make = (delegate: 'GPU' | 'CPU') => FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: '/models/blaze_face_short_range.tflite', delegate },
      runningMode: 'VIDEO',
      minDetectionConfidence: 0.6,
    });
    try { return await make('GPU'); } catch { return await make('CPU'); }
  })();
  detectorPromise.catch(() => { detectorPromise = null; });
  return detectorPromise;
}

export interface FaceCheck {
  state: 'loading' | 'ready' | 'unavailable';
  faces: number;
  confidence: number;           // 0–100, best face
  lighting: 'dark' | 'ok' | 'bright' | null;
  centered: boolean;
  /** Share of samples with exactly one face, no face and several faces, since the check started. */
  summary: () => { samples: number; oneFacePct: number; noFacePct: number; multiFacePct: number; avgConfidencePct: number };
}

export function useFaceCheck(video: RefObject<HTMLVideoElement | null>, enabled: boolean, intervalMs = 600): FaceCheck {
  const [state, setState] = useState<FaceCheck['state']>('loading');
  const [faces, setFaces] = useState(0);
  const [confidence, setConfidence] = useState(0);
  const [lighting, setLighting] = useState<FaceCheck['lighting']>(null);
  const [centered, setCentered] = useState(false);
  const stats = useRef({ samples: 0, one: 0, none: 0, multi: 0, confSum: 0 });

  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    let timer: number | undefined;
    const canvas = document.createElement('canvas');
    canvas.width = 32; canvas.height = 24;
    const g = canvas.getContext('2d', { willReadFrequently: true });

    loadDetector().then((detector) => {
      if (stop) return;
      setState('ready');
      let last = -1;
      const tick = () => {
        if (stop) return;
        const v = video.current;
        if (v && v.readyState >= 2 && v.videoWidth > 0) {
          try {
            const now = Math.max(performance.now(), last + 1);
            last = now;
            const res = detector.detectForVideo(v, now);
            const ds = res.detections;
            const best = ds.reduce((m, d) => Math.max(m, d.categories[0]?.score ?? 0), 0);
            setFaces(ds.length);
            setConfidence(Math.round(best * 100));
            const box = ds.length === 1 ? ds[0].boundingBox : undefined;
            if (box) {
              const cx = (box.originX + box.width / 2) / v.videoWidth;
              const cy = (box.originY + box.height / 2) / v.videoHeight;
              setCentered(Math.abs(cx - 0.5) < 0.22 && Math.abs(cy - 0.5) < 0.25 && box.width / v.videoWidth > 0.12);
            } else setCentered(false);
            const s = stats.current;
            s.samples++;
            if (ds.length === 1) { s.one++; s.confSum += best; } else if (ds.length === 0) s.none++; else s.multi++;
            if (g) {
              g.drawImage(v, 0, 0, 32, 24);
              const px = g.getImageData(0, 0, 32, 24).data;
              let sum = 0;
              for (let i = 0; i < px.length; i += 4) sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
              const avg = sum / (px.length / 4);
              setLighting(avg < 55 ? 'dark' : avg > 215 ? 'bright' : 'ok');
            }
          } catch { /* a frame can fail while the camera switches; try the next one */ }
        }
        timer = window.setTimeout(tick, intervalMs);
      };
      tick();
    }).catch(() => { if (!stop) setState('unavailable'); });

    return () => { stop = true; window.clearTimeout(timer); };
  }, [enabled, video, intervalMs]);

  return {
    state, faces, confidence, lighting, centered,
    summary: () => {
      const s = stats.current;
      const pct = (n: number) => (s.samples ? Math.round((n / s.samples) * 100) : 0);
      return { samples: s.samples, oneFacePct: pct(s.one), noFacePct: pct(s.none), multiFacePct: pct(s.multi), avgConfidencePct: s.one ? Math.round((s.confSum / s.one) * 100) : 0 };
    },
  };
}

/** Plain-language reading of the face check, for both sides of the call. */
export function faceCheckMessage(f: FaceCheck): { tone: 'good' | 'warn' | 'muted'; text: string } {
  if (f.state === 'loading') return { tone: 'muted', text: 'Starting face check…' };
  if (f.state === 'unavailable') return { tone: 'muted', text: 'Face check unavailable on this device' };
  if (f.faces === 0) return { tone: 'warn', text: 'No face detected' };
  if (f.faces > 1) return { tone: 'warn', text: `${f.faces} faces detected — only the applicant should be on camera` };
  if (f.lighting === 'dark') return { tone: 'warn', text: 'Face detected · too dark, add light' };
  if (f.lighting === 'bright') return { tone: 'warn', text: 'Face detected · too bright, avoid backlight' };
  if (!f.centered) return { tone: 'warn', text: 'Face detected · move to the centre' };
  return { tone: 'good', text: `One face detected · ${f.confidence}% confidence` };
}
