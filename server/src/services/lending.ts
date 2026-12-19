import type { Config } from '../config.js';

export const PURPOSES = {
  medical: 'Medical expenses',
  education: 'Education',
  rent: 'Rent & housing',
  business: 'Business needs',
  home_repair: 'Home repair',
  travel: 'Travel',
  family_event: 'Wedding / family event',
  debt_consolidation: 'Debt consolidation',
  emergency: 'Emergency expense',
  other: 'Other',
} as const;
export type Purpose = keyof typeof PURPOSES;

export const REQUEST_STATUSES = [
  'draft', 'submitted', 'under_review', 'approved', 'rejected', 'offer_accepted', 'active', 'repaid', 'cancelled', 'expired',
] as const;

export const OPEN_REQUEST_STATUSES = ['draft', 'submitted', 'under_review', 'approved', 'offer_accepted'];
export const MAX_OPEN_REQUESTS = 3;

export const bpsToPercent = (bps: number | null) => (bps == null ? null : bps / 100);
export const percentToBps = (pct: number) => Math.round(pct * 100);

export function lendingPolicy(cfg: Config) {
  return {
    minAmount: cfg.MIN_REQUEST_INR,
    maxAmount: cfg.MAX_REQUEST_INR,
    maxInterestRate: cfg.MAX_INTEREST_RATE_PERCENT,
    tenureOptions: cfg.TENURE_OPTIONS_MONTHS,
    listingDays: cfg.LISTING_DAYS,
    maxOpenRequests: MAX_OPEN_REQUESTS,
    purposes: Object.entries(PURPOSES).map(([value, label]) => ({ value, label })),
  };
}

export function requestDTO(r: any) {
  return {
    id: r.id,
    reference: r.reference,
    amountPaise: r.amount_paise,
    purpose: r.purpose,
    purposeDetails: r.purpose_details,
    tenureMonths: r.tenure_months,
    maxInterestRate: bpsToPercent(r.max_interest_bps),
    status: r.status,
    reviewNote: r.review_note,
    submittedAt: r.submitted_at,
    reviewedAt: r.reviewed_at,
    listedUntil: r.listed_until,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    ...(r.offer_count !== undefined ? { offerCount: r.offer_count } : {}),
    ...(r.agreement_id !== undefined ? { agreementId: r.agreement_id } : {}),
  };
}

export function offerDTO(o: any) {
  return {
    id: o.id,
    requestId: o.request_id,
    amountPaise: o.amount_paise,
    interestRate: bpsToPercent(o.interest_bps),
    message: o.message,
    status: o.status,
    createdAt: o.created_at,
    respondedAt: o.responded_at,
  };
}

export function agreementDTO(a: any) {
  return {
    id: a.id,
    reference: a.reference,
    requestId: a.request_id,
    principalPaise: a.principal_paise,
    interestRate: bpsToPercent(a.interest_bps),
    tenureMonths: a.tenure_months,
    installmentPaise: a.installment_paise,
    totalRepayablePaise: a.total_repayable_paise,
    status: a.status,
    disbursedAt: a.disbursed_at,
    createdAt: a.created_at,
  };
}

export function installmentDTO(i: any, today = new Date().toISOString().slice(0, 10)) {
  return {
    id: i.id,
    seq: i.seq,
    dueDate: i.due_date,
    principalPaise: i.principal_paise,
    interestPaise: i.interest_paise,
    amountPaise: i.amount_paise,
    status: i.status,
    overdue: i.status === 'scheduled' && i.due_date < today,
    paidAt: i.paid_at,
  };
}

export function transactionDTO(t: any, viewerId: string) {
  return {
    id: t.id,
    reference: t.reference,
    agreementId: t.agreement_id,
    agreementReference: t.agreement_reference,
    installmentSeq: t.installment_seq ?? null,
    type: t.type,
    direction: t.payer_id === viewerId ? 'out' : 'in',
    amountPaise: t.amount_paise,
    paymentMethod: t.payment_method,
    externalRef: t.external_ref,
    status: t.status,
    rejectionReason: t.rejection_reason,
    counterpartyName: t.payer_id === viewerId ? t.payee_name : t.payer_name,
    awaitingMyConfirmation: t.status === 'pending_confirmation' && t.payee_id === viewerId,
    createdAt: t.created_at,
    resolvedAt: t.resolved_at,
  };
}

/** Public-facing borrower name: first name + last initial. */
export const displayName = (full: string | null) => {
  if (!full) return 'AuraCash member';
  const parts = full.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
};
