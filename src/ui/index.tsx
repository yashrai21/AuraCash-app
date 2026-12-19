import { forwardRef, useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Info, Loader2, RefreshCw, X, XCircle } from 'lucide-react';
import type { Tone } from '../lib/labels';

export { clsx as cx };

/* ─────────── Button ─────────── */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark';
type Size = 'sm' | 'md' | 'lg';
const buttonBase =
  'inline-flex items-center justify-center gap-2 font-medium rounded-xl transition-all duration-150 select-none whitespace-nowrap disabled:opacity-50 active:scale-[0.98] disabled:active:scale-100';
const buttonVariant: Record<Variant, string> = {
  primary: 'bg-brand-600 text-on-brand shadow-[0_1px_0_rgb(255_255_255/0.15)_inset,0_1px_2px_rgb(0_0_0/0.4)] hover:bg-brand-700',
  secondary: 'bg-surface text-ink-800 border border-ink-200 shadow-card hover:bg-ink-25 hover:border-ink-300',
  ghost: 'text-ink-600 hover:bg-ink-100 hover:text-ink-900',
  danger: 'bg-surface text-red-700 border border-red-200 hover:bg-red-50',
  dark: 'bg-elevated text-ink-900 border border-ink-300 hover:bg-ink-300',
};
const buttonSize: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px]',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-5 text-[15px]',
};
export const buttonClass = (variant: Variant = 'primary', size: Size = 'md', extra?: string) =>
  clsx(buttonBase, buttonVariant[variant], buttonSize[size], extra);

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export function ButtonLink({ to, variant = 'primary', size = 'md', className, children, icon }: { to: string; variant?: Variant; size?: Size; className?: string; children: ReactNode; icon?: ReactNode }) {
  return (
    <Link to={to} className={buttonClass(variant, size, className)}>
      {icon}
      {children}
    </Link>
  );
}

/* ─────────── Card ─────────── */
export function Card({ className, children, as: As = 'section' }: { className?: string; children: ReactNode; as?: 'section' | 'div' | 'article' }) {
  // Callers may override the surface colour; only apply the default when none is given.
  const customBg = /(^|\s)bg-/.test(className ?? '');
  return <As className={clsx(!customBg && 'bg-surface', 'rounded-2xl border border-ink-200/80 shadow-card', className)}>{children}</As>;
}

export function CardHeader({ title, description, action, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={clsx('flex items-start justify-between gap-4 px-5 pt-5 pb-4 sm:px-6', className)}>
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-ink-900">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-ink-500">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* ─────────── Badge ─────────── */
const toneClass: Record<Tone, string> = {
  neutral: 'bg-ink-100 text-ink-600 ring-ink-200',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200',
  success: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  warning: 'bg-amber-50 text-amber-800 ring-amber-200',
  danger: 'bg-red-50 text-red-700 ring-red-200',
  info: 'bg-sky-50 text-sky-700 ring-sky-200',
};
const dotClass: Record<Tone, string> = {
  neutral: 'bg-ink-400', brand: 'bg-brand-500', success: 'bg-emerald-500', warning: 'bg-amber-500', danger: 'bg-red-500', info: 'bg-sky-500',
};
export function Badge({ tone = 'neutral', children, dot = true, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-sans text-xs font-medium tracking-normal ring-1 ring-inset whitespace-nowrap', toneClass[tone], className)}>
      {dot && <span className={clsx('size-1.5 rounded-full', dotClass[tone])} aria-hidden />}
      {children}
    </span>
  );
}

/* ─────────── Form fields ─────────── */
export function Field({ label, hint, error, children, htmlFor, optional, className }: {
  label: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; htmlFor?: string; optional?: boolean; className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between text-[13px] font-medium text-ink-700">
        <span>{label}</span>
        {optional && <span className="text-xs font-normal text-ink-400">Optional</span>}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 flex items-center gap-1 text-xs text-red-600" role="alert"><XCircle className="size-3.5" aria-hidden />{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-500">{hint}</p>
      ) : null}
    </div>
  );
}

const inputBase =
  'w-full rounded-xl border bg-surface text-sm text-ink-900 placeholder:text-ink-400 transition-colors focus:outline-none focus:ring-4 disabled:bg-ink-50 disabled:text-ink-500';
const inputState = (invalid?: boolean) =>
  invalid ? 'border-red-300 focus:border-red-400 focus:ring-red-100' : 'border-ink-200 hover:border-ink-300 focus:border-brand-400 focus:ring-brand-100';

export const Input = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> & { invalid?: boolean; prefix?: ReactNode; suffix?: ReactNode }>(
  function Input({ className, invalid, prefix, suffix, ...rest }, ref) {
    if (prefix || suffix) {
      return (
        <div className="relative">
          {prefix && <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-sm text-ink-500">{prefix}</span>}
          <input ref={ref} aria-invalid={invalid || undefined} className={clsx(inputBase, inputState(invalid), 'h-11', prefix ? 'pl-9' : 'pl-3.5', suffix ? 'pr-12' : 'pr-3.5', className)} {...rest} />
          {suffix && <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm text-ink-500">{suffix}</span>}
        </div>
      );
    }
    return <input ref={ref} aria-invalid={invalid || undefined} className={clsx(inputBase, inputState(invalid), 'h-11 px-3.5', className)} {...rest} />;
  },
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(function Select({ className, invalid, children, ...rest }, ref) {
  return (
    <select ref={ref} aria-invalid={invalid || undefined} className={clsx(inputBase, inputState(invalid), 'h-11 appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 20 20%27 fill=%27%236c7287%27%3E%3Cpath d=%27M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z%27/%3E%3C/svg%3E")] bg-[length:18px] bg-[right_0.75rem_center] bg-no-repeat pl-3.5 pr-10', className)} {...rest}>
      {children}
    </select>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function Textarea({ className, invalid, ...rest }, ref) {
  return <textarea ref={ref} aria-invalid={invalid || undefined} className={clsx(inputBase, inputState(invalid), 'min-h-24 px-3.5 py-2.5 leading-relaxed', className)} {...rest} />;
});

export function useFieldId(prefix = 'f') {
  return `${prefix}-${useId().replace(/:/g, '')}`;
}

/* ─────────── Segmented control ─────────── */
export function Segmented<T extends string>({ value, onChange, options, className, size = 'md', ariaLabel }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string; size?: 'sm' | 'md'; ariaLabel?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={clsx('inline-flex rounded-xl bg-ink-100 p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          type="button"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            'flex-1 rounded-lg font-medium transition-all inline-flex items-center justify-center gap-1.5',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-[13px]',
            value === o.value ? 'bg-surface text-ink-900 shadow-card' : 'text-ink-500 hover:text-ink-800',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ─────────── Feedback ─────────── */
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('animate-spin text-ink-400', className ?? 'size-5')} aria-label="Loading" />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('skeleton rounded-lg', className)} aria-hidden />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-6" aria-busy aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
      </div>
      <Skeleton className="h-72 rounded-2xl" />
    </div>
  );
}

export function EmptyState({ icon, title, description, action, className }: { icon: ReactNode; title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={clsx('flex flex-col items-center px-6 py-14 text-center', className)}>
      <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-ink-50 text-ink-400 ring-1 ring-ink-200 [&>svg]:size-5">{icon}</div>
      <h3 className="text-[15px] font-semibold text-ink-900">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-ink-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const message = error instanceof Error ? error.message : 'Something went wrong.';
  return (
    <div className={clsx('flex flex-col items-center px-6 py-12 text-center', className)} role="alert">
      <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-red-50 text-red-500 ring-1 ring-red-100"><AlertTriangle className="size-5" /></div>
      <h3 className="text-[15px] font-semibold text-ink-900">We couldn’t load this</h3>
      <p className="mt-1 max-w-sm text-sm text-ink-500">{message}</p>
      {onRetry && <Button variant="secondary" size="sm" className="mt-5" icon={<RefreshCw className="size-3.5" />} onClick={onRetry}>Try again</Button>}
    </div>
  );
}

const alertTone: Record<'info' | 'warning' | 'danger' | 'success' | 'brand', { box: string; icon: ReactNode }> = {
  info: { box: 'bg-sky-50 border-sky-200 text-sky-900', icon: <Info className="size-4 text-sky-600" /> },
  brand: { box: 'bg-brand-50 border-brand-200 text-brand-900', icon: <Info className="size-4 text-brand-600" /> },
  warning: { box: 'bg-amber-50 border-amber-200 text-amber-900', icon: <AlertTriangle className="size-4 text-amber-600" /> },
  danger: { box: 'bg-red-50 border-red-200 text-red-900', icon: <XCircle className="size-4 text-red-600" /> },
  success: { box: 'bg-emerald-50 border-emerald-200 text-emerald-900', icon: <CheckCircle2 className="size-4 text-emerald-600" /> },
};
export function Alert({ tone = 'info', title, children, action, className }: { tone?: keyof typeof alertTone; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  const t = alertTone[tone];
  return (
    <div className={clsx('flex gap-3 rounded-xl border px-4 py-3 text-sm', t.box, className)} role={tone === 'danger' ? 'alert' : 'status'}>
      <span className="mt-0.5 shrink-0">{t.icon}</span>
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={clsx('opacity-90', title && 'mt-0.5')}>{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

/* ─────────── Layout helpers ─────────── */
export function PageHeader({ title, description, actions, eyebrow, back }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode; back?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && <div className="mb-3">{back}</div>}
        {eyebrow && <div className="mb-1.5 text-xs font-medium uppercase tracking-[0.08em] text-brand-600">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold text-ink-900 sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-ink-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Stat({ label, value, sub, icon, emphasis, className }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; emphasis?: boolean; className?: string }) {
  return (
    <Card as="div" className={clsx('p-5', emphasis && 'bg-ink-950 border-ink-950 text-white', className)}>
      <div className="flex items-center justify-between">
        <p className={clsx('text-[13px] font-medium', emphasis ? 'text-ink-600' : 'text-ink-500')}>{label}</p>
        {icon && <span className={clsx('[&>svg]:size-4', emphasis ? 'text-brand-300' : 'text-ink-400')}>{icon}</span>}
      </div>
      <p className={clsx('mt-3 text-2xl font-semibold tnum tracking-tight font-display', emphasis ? 'text-white' : 'text-ink-900')}>{value}</p>
      {sub && <p className={clsx('mt-1 text-xs', emphasis ? 'text-ink-400' : 'text-ink-500')}>{sub}</p>}
    </Card>
  );
}

export function DescriptionList({ items, className }: { items: { label: ReactNode; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={clsx('divide-y divide-ink-100', className)}>
      {items.map((it, i) => (
        <div key={i} className="flex items-start justify-between gap-6 py-3 text-sm">
          <dt className="text-ink-500">{it.label}</dt>
          <dd className="text-right font-medium text-ink-900 tnum">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Avatar({ name, size = 'md' }: { name?: string | null; size?: 'sm' | 'md' | 'lg' }) {
  const initials = (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
  return (
    <span className={clsx('inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-100 to-brand-200 font-semibold text-brand-800 ring-1 ring-brand-200/70',
      size === 'sm' ? 'size-7 text-[11px]' : size === 'lg' ? 'size-14 text-lg' : 'size-9 text-xs')}>
      {initials}
    </span>
  );
}

export function ProgressBar({ value, max, label, className }: { value: number; max: number; label?: string; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={className}>
      <div className="h-2 w-full overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="h-full rounded-full bg-brand-600 transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/* ─────────── Modal ─────────── */
export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg';
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the latest onClose without re-running the open effect: callers often pass a new
  // function each render, and re-running would steal focus back to the first field mid-typing.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab' && ref.current) {
        const f = ref.current.querySelectorAll<HTMLElement>('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    setTimeout(() => ref.current?.querySelector<HTMLElement>('input,select,textarea,button:not([data-close])')?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-ink-950/50 backdrop-blur-[2px] animate-fade-in" onClick={onClose} aria-hidden />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="modal-title"
        className={clsx('relative w-full max-h-[92vh] overflow-y-auto rounded-t-3xl bg-surface shadow-pop animate-slide-up sm:rounded-2xl',
          size === 'sm' ? 'sm:max-w-md' : size === 'lg' ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <div className="flex items-start justify-between gap-4 px-6 pt-6">
          <div>
            <h2 id="modal-title" className="text-lg font-semibold text-ink-900">{title}</h2>
            {description && <p className="mt-1 text-sm text-ink-500">{description}</p>}
          </div>
          <button data-close onClick={onClose} className="-mr-2 -mt-1 rounded-lg p-2 text-ink-400 hover:bg-ink-100 hover:text-ink-700" aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="px-6 py-5">{children}</div>
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-ink-100 bg-ink-25 px-6 py-4 sm:flex-row sm:justify-end">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
