import Link from 'next/link';
import { APP_ROUTES } from '@/constants/routes';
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
        href={APP_ROUTES.CLAIM_STATUS}
        className='text-primary-token underline underline-offset-2'
      >
        See how to confirm it&apos;s you
      </Link>
    </p>
  );
}
