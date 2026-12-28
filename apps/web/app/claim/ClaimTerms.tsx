import Link from 'next/link';
import { paywall } from '@/lib/billing/offer/paywall';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import { cn } from '@/lib/utils';

/** What an unconfirmed artist reads before paying, and where to confirm. */
export function ClaimTerms({
  className,
  checkout,
}: {
  readonly className?: string;
  readonly checkout?: boolean;
}) {
  return (
    <p
      className={cn('text-sm text-secondary-token', className)}
      data-testid='checkout-go-live-terms'
    >
      {checkout ? paywall.privateTerms : PROOF_PENDING_TERMS}{' '}
      <Link
        href={CLAIM_STATUS_HREF}
        className='relative inline-block text-primary-token underline underline-offset-2 before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2'
      >
        {checkout ? paywall.explanation : 'See how to confirm it’s you'}
      </Link>
    </p>
  );
}
