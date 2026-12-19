import type { AgreementStatus, CashDirection, CashExchangeStatus, KycStatus, OfferStatus, RequestStatus, TxStatus } from './types';

export type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

export const requestStatus: Record<RequestStatus, { label: string; tone: Tone; hint: string }> = {
  draft: { label: 'Draft', tone: 'neutral', hint: 'Not yet submitted. Only you can see it.' },
  submitted: { label: 'Submitted', tone: 'info', hint: 'Waiting in the review queue.' },
  under_review: { label: 'Under review', tone: 'info', hint: 'Our credit team is reviewing your request.' },
  approved: { label: 'Receiving offers', tone: 'brand', hint: 'Visible to verified lenders. Compare and accept an offer.' },
  rejected: { label: 'Not approved', tone: 'danger', hint: 'This request was not approved.' },
  offer_accepted: { label: 'Offer accepted', tone: 'warning', hint: 'Waiting for the lender to transfer funds.' },
  active: { label: 'Active loan', tone: 'success', hint: 'Funds received. Repay on schedule.' },
  repaid: { label: 'Repaid', tone: 'success', hint: 'Fully repaid and closed.' },
  cancelled: { label: 'Cancelled', tone: 'neutral', hint: 'This request was cancelled.' },
  expired: { label: 'Expired', tone: 'neutral', hint: 'The listing closed without an accepted offer.' },
};

export const offerStatus: Record<OfferStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Pending', tone: 'info' },
  accepted: { label: 'Accepted', tone: 'success' },
  rejected: { label: 'Not selected', tone: 'neutral' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'neutral' },
};

export const agreementStatus: Record<AgreementStatus, { label: string; tone: Tone }> = {
  awaiting_disbursement: { label: 'Awaiting disbursement', tone: 'warning' },
  active: { label: 'Active', tone: 'success' },
  completed: { label: 'Repaid', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export const txStatus: Record<TxStatus, { label: string; tone: Tone }> = {
  pending_confirmation: { label: 'Awaiting confirmation', tone: 'warning' },
  confirmed: { label: 'Confirmed', tone: 'success' },
  rejected: { label: 'Disputed', tone: 'danger' },
};

export const kycStatus: Record<KycStatus, { label: string; tone: Tone }> = {
  not_started: { label: 'Not started', tone: 'neutral' },
  pending: { label: 'In review', tone: 'warning' },
  verified: { label: 'Verified', tone: 'success' },
  rejected: { label: 'Action needed', tone: 'danger' },
};

export const paymentMethods = [
  { value: 'upi', label: 'UPI' },
  { value: 'imps', label: 'IMPS' },
  { value: 'neft', label: 'NEFT' },
  { value: 'rtgs', label: 'RTGS' },
] as const;

export const occupationLabel: Record<string, string> = {
  salaried: 'Salaried',
  self_employed: 'Self-employed',
  business_owner: 'Business owner',
  student: 'Student',
  retired: 'Retired',
  other: 'Other',
};

export const cashStatus: Record<CashExchangeStatus, { label: string; tone: Tone }> = {
  requested: { label: 'Waiting for giver', tone: 'info' },
  accepted: { label: 'In progress', tone: 'brand' },
  declined: { label: 'Declined', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  completed: { label: 'Completed', tone: 'success' },
  disputed: { label: 'Disputed', tone: 'danger' },
  expired: { label: 'Expired', tone: 'neutral' },
};

/** Named from the member's side of the exchange. */
export const cashDirection: Record<CashDirection, { label: string; short: string; member: string; giver: string }> = {
  cash_out: { label: 'Get cash', short: 'Get cash', member: 'Pay online, receive cash', giver: 'Hand over cash, receive online' },
  cash_in: { label: 'Deposit cash', short: 'Deposit cash', member: 'Hand over cash, receive online', giver: 'Receive cash, pay online' },
};
