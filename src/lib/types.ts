export type KycStatus = 'not_started' | 'pending' | 'verified' | 'rejected';
export type RequestStatus =
  | 'draft' | 'submitted' | 'under_review' | 'approved' | 'rejected' | 'offer_accepted' | 'active' | 'repaid' | 'cancelled' | 'expired';
export type OfferStatus = 'pending' | 'accepted' | 'rejected' | 'withdrawn' | 'expired';
export type AgreementStatus = 'awaiting_disbursement' | 'active' | 'completed' | 'cancelled';
export type TxStatus = 'pending_confirmation' | 'confirmed' | 'rejected';
export type Mode = 'borrow' | 'lend' | 'cash';

export interface Me {
  id: string;
  fullName: string | null;
  email: string | null;
  emailVerified: boolean;
  phone: string | null;
  phoneVerified: boolean;
  isAdmin: boolean;
  lenderEnabled: boolean;
  cashGiverEnabled: boolean;
  hasPassword: boolean;
  kycStatus: KycStatus;
  kycRejectionReason: string | null;
  linkedProviders: ('google' | 'apple')[];
  memberSince: string;
  needsOnboarding: boolean;
}

export interface Policy {
  minAmount: number;
  maxAmount: number;
  maxInterestRate: number;
  tenureOptions: number[];
  listingDays: number;
  maxOpenRequests: number;
  purposes: { value: string; label: string }[];
}

export interface CashPolicy {
  minAmount: number;
  maxAmount: number;
  maxFeePercent: number;
  maxOpenExchanges: number;
  requestTtlHours: number;
}

export interface PublicConfig {
  policy: Policy;
  cashPolicy: CashPolicy;
  authMethods: { password: boolean; phone: boolean; email: boolean; google: boolean; apple: boolean; adminSignup: boolean };
  supportEmail: string | null;
}

export interface CashRequest {
  id: string;
  reference: string;
  amountPaise: number;
  purpose: string;
  purposeDetails: string;
  tenureMonths: number;
  maxInterestRate: number | null;
  status: RequestStatus;
  reviewNote: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  listedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  offerCount?: number;
  agreementId?: string | null;
}

export interface Offer {
  id: string;
  requestId: string;
  amountPaise: number;
  interestRate: number;
  message: string;
  status: OfferStatus;
  createdAt: string;
  respondedAt: string | null;
}

export interface BorrowerOffer extends Offer {
  lender: { name: string; memberSince: string; completedDeals: number };
  estimatedInstallmentPaise: number;
  estimatedTotalPaise: number;
}

export interface LenderOffer extends Offer {
  request: { reference: string; purpose: string; tenureMonths: number; status: RequestStatus };
  borrowerName: string;
  agreementId: string | null;
  estimatedInstallmentPaise: number;
}

export interface Agreement {
  id: string;
  reference: string;
  requestId: string;
  principalPaise: number;
  interestRate: number;
  tenureMonths: number;
  installmentPaise: number;
  totalRepayablePaise: number;
  status: AgreementStatus;
  disbursedAt: string | null;
  createdAt: string;
}

export interface AgreementSummary extends Agreement {
  purpose: string;
  role: 'borrower' | 'lender';
  counterpartyName: string;
  paidInstallments: number;
  repaidPaise: number;
  nextInstallment: { seq: number; dueDate: string; amountPaise: number; status: string; overdue: boolean } | null;
}

export interface Installment {
  id: string;
  seq: number;
  dueDate: string;
  principalPaise: number;
  interestPaise: number;
  amountPaise: number;
  status: 'scheduled' | 'payment_reported' | 'paid';
  overdue: boolean;
  paidAt: string | null;
}

export interface Transaction {
  id: string;
  reference: string;
  agreementId: string;
  agreementReference: string;
  installmentSeq: number | null;
  type: 'disbursement' | 'repayment';
  direction: 'in' | 'out';
  amountPaise: number;
  paymentMethod: 'upi' | 'imps' | 'neft' | 'rtgs';
  externalRef: string;
  status: TxStatus;
  rejectionReason: string | null;
  counterpartyName: string;
  awaitingMyConfirmation: boolean;
  createdAt: string;
  resolvedAt: string | null;
}

export interface Listing extends CashRequest {
  borrower: {
    name: string; city: string; state: string; occupation: string; monthlyIncomePaise: number; memberSince: string;
    loansRepaid: number; activeLoans: number; kycVerified: boolean;
  };
  myOffer: { id: string; status: OfferStatus; interestRate: number; amountPaise: number } | null;
  pendingOfferCount: number;
}

export interface Notification {
  id: string; kind: string; title: string; body: string; link: string | null; read: boolean; createdAt: string;
}

export type CashDirection = 'cash_out' | 'cash_in';
export type CashExchangeStatus = 'requested' | 'accepted' | 'declined' | 'cancelled' | 'completed' | 'disputed' | 'expired';

export interface CashPoint {
  id: string;
  displayName: string;
  city: string;
  area: string;
  pincode: string;
  hours: string;
  offersCashOut: boolean;
  offersCashIn: boolean;
  minPaise: number;
  maxPaise: number;
  feeRate: number;
  isActive: boolean;
  giver: { name: string; memberSince: string; kycVerified: boolean };
  completedExchanges: number;
  meetingPoint?: string;
  upiId?: string;
}

export interface CashExchange {
  id: string;
  reference: string;
  direction: CashDirection;
  role: 'customer' | 'giver' | 'admin';
  status: CashExchangeStatus;
  cashPaise: number;
  feePaise: number;
  feeRate: number;
  onlinePaise: number;
  note: string;
  preferredTime: string;
  /** Posted to everyone nearby; no cash giver has accepted yet. `point` then holds the member's own area. */
  isOpenRequest: boolean;
  point: { id: string | null; displayName: string; city: string; area: string; pincode: string; hours: string };
  counterparty: { name: string; phone: string | null };
  parties?: { giver: { name: string; phone: string }; customer: { name: string; phone: string } };
  meetingPoint: string | null;
  payTo: string | null;
  online: { method: 'upi' | 'imps' | 'neft' | null; ref: string | null; reportedAt: string | null; confirmedAt: string | null };
  cashConfirmedAt: string | null;
  closeReason: string | null;
  resolutionNote: string | null;
  disputedByMe: boolean;
  createdAt: string;
  acceptedAt: string | null;
  completedAt: string | null;
  iPayOnline: boolean;
  can: {
    accept: boolean; decline: boolean; cancel: boolean; reportOnline: boolean; confirmOnline: boolean; rejectOnline: boolean; confirmCash: boolean; dispute: boolean;
  };
}

export interface OpenCashRequest {
  id: string;
  reference: string;
  direction: CashDirection;
  cashPaise: number;
  feePaise: number;
  feeRate: number;
  onlinePaise: number;
  location: { city: string; area: string; pincode: string };
  samePincode: boolean;
  preferredTime: string;
  note: string;
  member: string;
  createdAt: string;
  expiresAt: string;
}
