// @coverage-via apps/web/components/features/profile/templates/ProfileCompactSurface.test.tsx
import { ArrowRight } from 'lucide-react';
import { FooterBranding } from '@/components/molecules/FooterBranding';
import { ProofClaimCtaLink } from '@/features/profile/ProofClaimCtaLink';

interface ProfileCompactCreditProps {
  readonly artistHandle: string;
  readonly proofClaimCta?: {
    readonly href: string;
    readonly label: string;
  } | null;
  readonly hideJovieBranding?: boolean;
}

/**
 * The one Jovie credit at the foot of the phone profile (JOV-17925). Proof
 * profiles carry the claim line, which is the credit; free public profiles
 * carry the Jovie mark for the paid removal upgrade to take away (JOV-8777).
 * Opt-outs (previews, demos) pass hideJovieBranding.
 */
export function ProfileCompactCredit({
  artistHandle,
  proofClaimCta,
  hideJovieBranding = false,
}: Readonly<ProfileCompactCreditProps>) {
  if (proofClaimCta) {
    return (
      <div
        className='flex justify-center pb-4 pt-2'
        data-testid='profile-proof-claim-bar'
      >
        <ProofClaimCtaLink
          href={proofClaimCta.href}
          label={proofClaimCta.label}
          ariaLabel={`jov.ie/you ${proofClaimCta.label}`}
          testId='profile-proof-claim-bar-cta'
          className='inline-flex h-11 items-center gap-2 rounded-full px-3 text-sm font-medium text-on-media/62 transition-colors duration-subtle hover:text-on-media focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-media/70'
        >
          <span>
            <span className='text-on-media/55'>jov.ie/</span>you
          </span>{' '}
          <span className='inline-flex items-center gap-1 text-on-media'>
            {proofClaimCta.label}
            <ArrowRight className='size-3.5' aria-hidden='true' />
          </span>
        </ProofClaimCtaLink>
      </div>
    );
  }
  if (hideJovieBranding) return null;
  return (
    <div
      className='flex justify-center pb-4 pt-2'
      data-testid='profile-jovie-branding'
    >
      <FooterBranding
        artistHandle={artistHandle}
        variant='linear'
        showCTA={false}
        size='sm'
        mark='brand'
      />
    </div>
  );
}
