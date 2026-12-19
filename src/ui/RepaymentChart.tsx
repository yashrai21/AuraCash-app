import { useState } from 'react';
import { compactMoney, money } from '../lib/format';

/**
 * Expected repayments per month, split into received vs still due.
 * Received is the one coloured series (#f2545c, validated on dark surface #1f1f1f); still-due is neutral context grey.
 */
const RECEIVED = '#f2545c';
const DUE = '#6b6b6b';

export interface MonthPoint { month: string; expectedPaise: number; receivedPaise: number }

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' });
const monthLong = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

function niceMax(v: number) {
  if (v <= 0) return 100_00;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / exp;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * exp;
}

export function RepaymentChart({ data }: { data: MonthPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = 220, padL = 52, padR = 8, padT = 12, padB = 28;
  const max = niceMax(Math.max(...data.map((d) => d.expectedPaise)));
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const slot = plotW / data.length;
  const barW = Math.min(44, slot * 0.5);
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const empty = data.every((d) => d.expectedPaise === 0);

  return (
    <div>
      <div className="mb-3 flex items-center gap-5 text-xs text-ink-600" aria-hidden>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: RECEIVED }} />Received</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: DUE }} />Still due</span>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Expected repayments by month, split into received and still due. Table follows.">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--color-ink-200)" strokeWidth={1} />
              <text x={padL - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-ink-400 text-[11px] tnum">{compactMoney(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = padL + slot * i + slot / 2;
            const x = cx - barW / 2;
            const due = Math.max(0, d.expectedPaise - d.receivedPaise);
            const recTop = y(d.receivedPaise);
            const dueTop = y(d.receivedPaise + due);
            const r = 4;
            const segment = (top: number, bottom: number, rounded: boolean, fill: string) => {
              const h = bottom - top;
              if (h <= 0) return null;
              const rr = rounded ? Math.min(r, h) : 0;
              return <path d={`M${x},${bottom} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + barW - rr} Q${x + barW},${top} ${x + barW},${top + rr} V${bottom} Z`} fill={fill} />;
            };
            const base = y(0);
            return (
              <g key={d.month} opacity={hover === null || hover === i ? 1 : 0.55}>
                {segment(recTop, base, due === 0, RECEIVED)}
                {/* 2px surface gap between stacked segments */}
                {segment(dueTop, d.receivedPaise > 0 ? recTop - 2 : base, true, DUE)}
                <text x={cx} y={H - 8} textAnchor="middle" className="fill-ink-500 text-[11px]">{monthLabel(d.month)}</text>
                <rect x={padL + slot * i} y={padT} width={slot} height={plotH} fill="transparent"
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
                  aria-label={`${monthLong(d.month)}: ${money(d.receivedPaise)} received, ${money(due)} still due`} />
              </g>
            );
          })}
          <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke="var(--color-ink-300)" strokeWidth={1} />
        </svg>
        {hover !== null && (() => {
          const d = data[hover];
          const left = ((padL + slot * hover + slot / 2) / W) * 100;
          return (
            <div className="pointer-events-none absolute top-0 z-10 w-44 -translate-x-1/2 rounded-lg border border-ink-300 bg-elevated px-3 py-2.5 text-xs text-ink-900 shadow-pop" style={{ left: `${Math.min(85, Math.max(15, left))}%` }}>
              <p className="font-medium">{monthLong(d.month)}</p>
              <p className="mt-1.5 flex justify-between gap-3"><span className="flex items-center gap-1.5 text-ink-600"><span className="size-2 rounded-sm" style={{ background: RECEIVED }} />Received</span><span className="tnum">{money(d.receivedPaise)}</span></p>
              <p className="mt-1 flex justify-between gap-3"><span className="flex items-center gap-1.5 text-ink-600"><span className="size-2 rounded-sm" style={{ background: DUE }} />Still due</span><span className="tnum">{money(Math.max(0, d.expectedPaise - d.receivedPaise))}</span></p>
            </div>
          );
        })()}
        {empty && <p className="absolute inset-0 flex items-center justify-center pb-6 text-sm text-ink-400">No repayments scheduled in the next six months</p>}
      </div>
      <table className="sr-only">
        <caption>Repayments by month</caption>
        <thead><tr><th>Month</th><th>Expected</th><th>Received</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.month}><td>{monthLong(d.month)}</td><td>{money(d.expectedPaise)}</td><td>{money(d.receivedPaise)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
