import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  MarketingContainer,
  MarketingHero,
  MarketingPageShell,
} from '@/components/marketing';
import { MarketingCtaSection } from '@/components/site/MarketingCtaSection';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import {
  ARTIST_VISIBILITY_OFFER_CONTRACT_ID,
  getPublicPriceClaim,
  type PublicPriceClaim,
} from '@/lib/billing/offer-truth';

/** Comparison lead: names the table's job without repeating card copy. */
const PRICING_COMPARE_BODY = 'What each plan includes.';

function formatMonthlyPrice(claim: PublicPriceClaim): string {
  return `${claim.priceLabel}/month`;
}

interface PricingRecipeBodyProps {
  readonly requestAccessCopy: string;
  readonly plans: ReactNode;
  readonly comparisonChart: ReactNode;
  readonly structuredData?: ReactNode;
  /** Renders nothing when the visibility-audit offer is off. */
  readonly auditOffer?: ReactNode;
}

export function PricingRecipeBody({
  requestAccessCopy,
  plans,
  comparisonChart,
  structuredData,
  auditOffer = null,
}: Readonly<PricingRecipeBodyProps>) {
  const proClaim = getPublicPriceClaim('pro');
  const proMonthlyPrice = formatMonthlyPrice(proClaim);

  return (
    <MarketingPageShell className='system-b-pricing-page'>
      <div data-offer-contract={ARTIST_VISIBILITY_OFFER_CONTRACT_ID}>
        {structuredData}

        <MarketingHero
          className='system-b-pricing-hero'
          headingId='pricing-hero-heading'
          testId='marketing-section-hero'
          sectionVariant='centered-none'
          sectionOwner='apps/web/components/organisms/PricingRecipeBody.tsx'
          headline='Pricing'
          logos={false}
          subtitle={`Jovie profiles are free forever. ${proClaim.displayName} is ${proMonthlyPrice}, self-serve.`}
        />

        <section
          aria-label='Plans'
          className='system-b-pricing-section system-b-pricing-section--plans'
          data-testid='marketing-section-pricing'
          data-marketing-owner='apps/web/components/organisms/PricingRecipeBody.tsx'
          data-marketing-variant='tier-cards-recommended'
        >
          <MarketingContainer width='page'>
            <div className='system-b-pricing-plans'>{plans}</div>
            {auditOffer}
          </MarketingContainer>
        </section>

        <section
          aria-labelledby='pricing-compare-heading'
          data-testid='marketing-section-comparison'
          data-marketing-owner='apps/web/components/organisms/PricingRecipeBody.tsx'
          data-marketing-variant='feature-matrix'
          className='system-b-pricing-section'
        >
          <MarketingContainer width='page' className='grid gap-5'>
            <div className='grid gap-2'>
              <h2
                id='pricing-compare-heading'
                className='marketing-type-section text-balance'
              >
                Compare all features
              </h2>
              <p className='marketing-type-lede text-secondary-token'>
                {PRICING_COMPARE_BODY}
              </p>
            </div>
            {comparisonChart}
          </MarketingContainer>
        </section>

        <PricingPlanActions
          headingId='pricing-get-started-heading'
          className='system-b-pricing-final'
        >
          <MarketingContainer width='page'>
            <div>
              <h2
                id='pricing-get-started-heading'
                className='system-b-pricing-section-title'
              >
                Get started
              </h2>
              <p className='system-b-pricing-final-copy'>{requestAccessCopy}</p>
              <div className='system-b-pricing-actions system-b-pricing-actions--center'>
                <Link
                  href={proClaim.ctaHref}
                  prefetch={false}
                  className='system-b-pricing-secondary-link'
                >
                  {proClaim.ctaLabel}
                </Link>
              </div>
            </div>
          </MarketingContainer>
        </PricingPlanActions>
      </div>
    </MarketingPageShell>
  );
}

export function PricingPlanActions({
  headingId,
  className,
  children,
}: {
  readonly headingId: string;
  readonly className: string;
  readonly children: ReactNode;
}) {
  return (
    <MarketingCtaSection
      aria-labelledby={headingId}
      className={className}
      data-testid='marketing-section-cta'
      data-marketing-owner='apps/web/components/organisms/PricingRecipeBody.tsx'
      data-marketing-variant='plan-actions'
      data-pen-contract={MARKETING_PEN_CONTRACT_IDS.section.cta}
    >
      {children}
    </MarketingCtaSection>
  );
}
