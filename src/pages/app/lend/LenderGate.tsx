import type { ReactNode } from 'react';
import { BadgeCheck } from 'lucide-react';
import { useMe } from '../../../lib/queries';
import { ButtonLink, Card, EmptyState } from '../../../ui';
import { ActivateLending } from './ActivateLending';

/** Lending pages require lending to be activated and KYC to be verified. */
export function LenderGate({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  if (!me?.lenderEnabled) return <ActivateLending />;
  if (me.kycStatus !== 'verified') {
    return (
      <Card>
        <EmptyState icon={<BadgeCheck />} title={me.kycStatus === 'pending' ? 'KYC under review' : 'Verify your identity to lend'}
          description={me.kycStatus === 'pending' ? 'You’ll get access to the marketplace as soon as your KYC is verified.' : 'Lenders must complete KYC before viewing borrower requests or making offers.'}
          action={me.kycStatus !== 'pending' && <ButtonLink to="/app/kyc" size="sm">Complete KYC</ButtonLink>} />
      </Card>
    );
  }
  return <>{children}</>;
}
