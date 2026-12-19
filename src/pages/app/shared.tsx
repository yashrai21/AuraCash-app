import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowLeft, BadgeCheck, Check, Clock } from 'lucide-react';
import { Alert, Badge, buttonClass } from '../../ui';
import { agreementStatus, offerStatus, requestStatus, txStatus } from '../../lib/labels';
import type { AgreementStatus, KycStatus, OfferStatus, RequestStatus, TxStatus } from '../../lib/types';

export const RequestBadge = ({ status }: { status: RequestStatus }) => <Badge tone={requestStatus[status].tone}>{requestStatus[status].label}</Badge>;
export const OfferBadge = ({ status }: { status: OfferStatus }) => <Badge tone={offerStatus[status].tone}>{offerStatus[status].label}</Badge>;
export const AgreementBadge = ({ status }: { status: AgreementStatus }) => <Badge tone={agreementStatus[status].tone}>{agreementStatus[status].label}</Badge>;
export const TxBadge = ({ status }: { status: TxStatus }) => <Badge tone={txStatus[status].tone}>{txStatus[status].label}</Badge>;

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link to={to} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-500 hover:text-ink-800"><ArrowLeft className="size-3.5" />{children}</Link>;
}

/** Shown wherever an action needs verified KYC. */
export function KycNotice({ status, action }: { status: KycStatus; action: string }) {
  if (status === 'verified') return null;
  const content = {
    not_started: { tone: 'brand' as const, title: 'Verify your identity to get started', body: `KYC takes about 3 minutes and is required to ${action}.` },
    pending: { tone: 'info' as const, title: 'Your KYC is being reviewed', body: `We’ll notify you as soon as it’s verified. You’ll then be able to ${action}.` },
    rejected: { tone: 'danger' as const, title: 'Your KYC needs attention', body: 'Please review the feedback and resubmit your details.' },
  }[status];
  return (
    <Alert tone={content.tone} title={content.title} className="mb-6"
      action={status !== 'pending' ? <Link to="/app/kyc" className={buttonClass('primary', 'sm')}><BadgeCheck className="size-4" />{status === 'rejected' ? 'Review KYC' : 'Start KYC'}</Link> : undefined}>
      {content.body}
    </Alert>
  );
}

const flow: RequestStatus[] = ['draft', 'submitted', 'under_review', 'approved', 'offer_accepted', 'active', 'repaid'];
const flowLabel: Partial<Record<RequestStatus, string>> = {
  draft: 'Draft', submitted: 'Submitted', under_review: 'Under review', approved: 'Receiving offers', offer_accepted: 'Offer accepted', active: 'Funded', repaid: 'Repaid',
};

/** Horizontal progress through the request lifecycle. */
export function RequestTimeline({ status }: { status: RequestStatus }) {
  const terminal = ['rejected', 'cancelled', 'expired'].includes(status);
  const idx = flow.indexOf(status);
  return (
    <ol className="flex items-start overflow-x-auto pb-1">
      {flow.map((s, i) => {
        const done = !terminal && (i < idx || status === 'repaid');
        const current = !terminal && i === idx && status !== 'repaid';
        return (
          <li key={s} className="flex min-w-[88px] flex-1 flex-col items-center text-center">
            <div className="flex w-full items-center">
              <span className={clsx('h-0.5 flex-1', i === 0 ? 'opacity-0' : done || current ? 'bg-brand-500' : 'bg-ink-200')} />
              <span className={clsx('flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ring-4 ring-surface',
                done ? 'bg-brand-600 text-on-brand' : current ? 'bg-surface text-brand-700 ring-brand-100 border-2 border-brand-500' : 'bg-ink-100 text-ink-400')}>
                {done ? <Check className="size-3.5" /> : current ? <Clock className="size-3" /> : i + 1}
              </span>
              <span className={clsx('h-0.5 flex-1', i === flow.length - 1 ? 'opacity-0' : done ? 'bg-brand-500' : 'bg-ink-200')} />
            </div>
            <span className={clsx('mt-2 text-[11.5px] font-medium', done || current ? 'text-ink-800' : 'text-ink-400')}>{flowLabel[s]}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="text-[15px] font-semibold text-ink-900">{children}</h2>
      {action}
    </div>
  );
}
