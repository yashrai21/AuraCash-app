/** Loan maths. All amounts are integer paise; rates are basis points per annum. */

export interface ScheduleLine {
  seq: number;
  dueDate: string; // YYYY-MM-DD
  principal: number;
  interest: number;
  amount: number;
}

/** Equated monthly instalment on a reducing balance, rounded up to the paisa. */
export function monthlyInstallment(principal: number, annualBps: number, months: number) {
  if (annualBps === 0) return Math.ceil(principal / months);
  const r = annualBps / 10000 / 12;
  const f = Math.pow(1 + r, months);
  return Math.ceil((principal * r * f) / (f - 1));
}

export function addMonths(isoDate: string, months: number) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** Builds an amortisation schedule. The final line absorbs rounding so totals are exact. */
export function buildSchedule(principal: number, annualBps: number, months: number, startDate: string): ScheduleLine[] {
  const emi = monthlyInstallment(principal, annualBps, months);
  const r = annualBps / 10000 / 12;
  let balance = principal;
  const lines: ScheduleLine[] = [];
  for (let seq = 1; seq <= months; seq++) {
    const interest = Math.round(balance * r);
    let principalPart = emi - interest;
    if (seq === months || principalPart > balance) principalPart = balance;
    balance -= principalPart;
    lines.push({
      seq,
      dueDate: addMonths(startDate, seq),
      principal: principalPart,
      interest,
      amount: principalPart + interest,
    });
  }
  return lines;
}

export const scheduleTotal = (lines: ScheduleLine[]) => lines.reduce((s, l) => s + l.amount, 0);
