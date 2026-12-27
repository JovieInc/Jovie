import Link from 'next/link';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import { cn } from '@/lib/utils';

/** What an unconfirmed artist reads before paying, and where to confirm. */
export function ClaimTerms({ className }: { readonly className?: string }) {
  return (
    <p
      className={cn('text-sm text-secondary-token', className)}
      data-testid='checkout-go-live-terms'
    >
      {PROOF_PENDING_TERMS}{' '}
      <Link
        href={CLAIM_STATUS_HREF}
        className='inline-flex min-h-11 items-center text-primary-token underline underline-offset-2'
      >
        See how to confirm it’s you
      </Link>
    </p>
  );
}
