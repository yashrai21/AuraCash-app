import { useRef } from 'react';
import clsx from 'clsx';

/** Six single-digit boxes with paste and SMS autofill support. */
export function OtpInput({ value, onChange, invalid, disabled, autoFocus }: { value: string; onChange: (v: string) => void; invalid?: boolean; disabled?: boolean; autoFocus?: boolean }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = value.padEnd(6, ' ').slice(0, 6).split('');
  const set = (i: number, d: string) => {
    const next = digits.map((x, j) => (j === i ? d : x)).join('').replace(/\s+$/, '');
    onChange(next.replace(/ /g, ''));
  };
  return (
    <div className="flex justify-between gap-2" role="group" aria-label="6-digit verification code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          value={d.trim()}
          disabled={disabled}
          autoFocus={autoFocus && i === 0}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1}`}
          maxLength={i === 0 ? 6 : 1}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '');
            if (v.length > 1) {
              onChange(v.slice(0, 6));
              refs.current[Math.min(v.length, 6) - 1]?.focus();
              return;
            }
            set(i, v);
            if (v && i < 5) refs.current[i + 1]?.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !d.trim() && i > 0) refs.current[i - 1]?.focus();
            if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
            if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus();
          }}
          onPaste={(e) => {
            const v = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
            if (v) { e.preventDefault(); onChange(v); refs.current[Math.min(v.length, 6) - 1]?.focus(); }
          }}
          className={clsx(
            'h-14 w-full min-w-0 rounded-xl border bg-surface text-center font-display text-2xl font-semibold tnum text-ink-900 transition-all focus:outline-none focus:ring-4',
            invalid ? 'border-red-300 focus:ring-red-100' : 'border-ink-200 focus:border-brand-400 focus:ring-brand-100',
          )}
        />
      ))}
    </div>
  );
}
