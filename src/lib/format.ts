const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Formats integer paise as rupees. Shows paise only when present (or forced). */
export function money(paise: number, opts: { exact?: boolean } = {}) {
  if (opts.exact || paise % 100 !== 0) return inr2.format(paise / 100);
  return inr0.format(paise / 100);
}

export function compactMoney(paise: number) {
  const r = paise / 100;
  if (r >= 1e7) return `₹${(r / 1e7).toFixed(r >= 1e8 ? 0 : 1)}Cr`;
  if (r >= 1e5) return `₹${(r / 1e5).toFixed(r >= 1e6 ? 0 : 1)}L`;
  if (r >= 1e3) return `₹${(r / 1e3).toFixed(r >= 1e4 ? 0 : 1)}k`;
  return inr0.format(r);
}

export const rupees = (n: number) => inr0.format(n);

export function date(value: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!value) return '—';
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  return d.toLocaleDateString('en-IN', opts);
}

export function dateTime(value: string | Date | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function relative(value: string | Date) {
  const diff = (Date.now() - new Date(value).getTime()) / 1000;
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.round(diff / 86400)} d ago`;
  return date(value);
}

export function daysUntil(value: string | Date) {
  return Math.ceil((new Date(value).getTime() - Date.now()) / 86_400_000);
}

export const percent = (n: number | null | undefined) => (n == null ? '—' : `${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`);

export const months = (n: number) => `${n} month${n === 1 ? '' : 's'}`;

export const maskPhone = (p: string) => p.replace(/^(\+\d{2})(\d+)(\d{4})$/, (_, a, b, c) => `${a} ${'•'.repeat(b.length)} ${c}`);

/** EMI on a reducing balance; mirrors server/src/lib/money.ts for previews. */
export function estimateInstallment(principalPaise: number, annualRatePct: number, tenure: number) {
  if (annualRatePct === 0) return Math.ceil(principalPaise / tenure);
  const r = annualRatePct / 100 / 12;
  const f = Math.pow(1 + r, tenure);
  return Math.ceil((principalPaise * r * f) / (f - 1));
}
