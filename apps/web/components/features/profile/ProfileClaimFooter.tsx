'use client';

import {
  ProofClaimCtaLink,
  proofClaimFooterClassName,
} from '@/features/profile/ProofClaimCtaLink';
import { useIsAuthenticated } from '@/hooks/useIsAuthenticated';
import { track } from '@/lib/analytics';
import { cn } from '@/lib/utils';
import { ClaimAttributionLink } from './ClaimAttributionLink';

export interface ProfileClaimFooterProps {
  readonly href: string;
  readonly className?: string;
  /** When false, hide for owners / claimed-by-viewer surfaces. Default true. */
  readonly enabled?: boolean;
  /** Taste-safe label. Proof profiles use Request access / Get yours. */
  readonly label?: string;
  /** When true, clicks emit the proof-to-claim funnel event. */
  readonly proofClaim?: boolean;
}

/**
 * Growth footer under the public profile card (JOV-3544). Hidden for
 * authenticated viewers; pairs with in-card Via Jovie branding on desktop.
 */
export function ProfileClaimFooter({
  href,
  className,
  enabled = true,
  label = href.startsWith('/claim/why?')
    ? 'Is this your page?'
    : 'Claim Your Profile',
  proofClaim = false,
}: ProfileClaimFooterProps) {
  const isAuthenticated = useIsAuthenticated();

  if (!enabled || isAuthenticated) {
    return null;
  }

  const content = (
    <>
      <span className='text-on-media/55'>Jovie</span>
      <span className='text-on-media/30' aria-hidden='true'>
        ·
      </span>
      <span>{label}</span>
    </>
  );

  return (
    <div
      className={cn('flex w-full justify-center pt-4', className)}
      data-testid='profile-claim-footer'
    >
      {proofClaim ? (
        <ProofClaimCtaLink
          href={href}
          label={label}
          ariaLabel={`Jovie · ${label}`}
          className={proofClaimFooterClassName()}
          testId='profile-claim-footer-cta'
        >
          {content}
        </ProofClaimCtaLink>
      ) : (
        <ClaimAttributionLink
          href={href}
          className={proofClaimFooterClassName()}
          data-testid='profile-claim-footer-cta'
          onClick={() => {
            track('profile_claim_footer_click', {
              destination: href,
            });
          }}
        >
          {content}
        </ClaimAttributionLink>
      )}
    </div>
  );
}
