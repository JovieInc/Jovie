import { MarketingPageShell } from '@/components/marketing';
import { ArtistProfileModeSwitcher } from '@/components/marketing/artist-profile/ArtistProfileModeSwitcher';
import { MarketingContainer } from '@/components/marketing/MarketingContainer';
import { MarketingCtaSection } from '@/components/site/MarketingCtaSection';
import { PRODUCT_COPY } from '@/data/productCopy';
import { ProductClaimHandleForm } from './ProductClaimHandleForm';
import { ProductExploreLinks } from './ProductExploreLinks';
import { PRODUCT_RELEASE_PREVIEW } from './productReleasePreview';
import './ProductLanding.css';

const SECTION_OWNER = 'apps/web/app/(marketing)/product/ProductLanding.tsx';

function ProductHero() {
  const { hero, claimCard } = PRODUCT_COPY;

  return (
    <section
      aria-labelledby='product-hero-heading'
      data-testid='marketing-section-hero'
      data-axis='center'
      data-marketing-owner={SECTION_OWNER}
      data-marketing-variant='centered-none'
      className='py-16 text-center sm:py-20 lg:py-24'
    >
      <MarketingContainer width='page'>
        <div className='mx-auto grid max-w-3xl grid-cols-1 justify-items-center gap-6'>
          <h1
            id='product-hero-heading'
            data-testid='product-hero-heading'
            className='marketing-type-display text-balance'
            data-wrap='editorial-title'
          >
            {hero.headline}
          </h1>
          <p className='marketing-type-lede max-w-xl text-pretty text-secondary-token'>
            {hero.support}
          </p>
          <div className='w-full max-w-md' data-testid='product-claim-card'>
            <ProductClaimHandleForm
              domain={claimCard.domain}
              placeholder={claimCard.handle}
              submitLabel={claimCard.cta}
              surface='field'
            />
            <p className='text-sm text-secondary-token'>{claimCard.proof}</p>
          </div>
        </div>
      </MarketingContainer>
    </section>
  );
}

function ProductClose() {
  const { claimCard, close } = PRODUCT_COPY;

  return (
    <MarketingCtaSection
      className='border-t border-subtle py-12 text-center sm:py-16'
      data-testid='marketing-section-cta'
      data-marketing-variant='editorial-search'
      data-marketing-owner={SECTION_OWNER}
      aria-labelledby='product-close-heading'
    >
      <MarketingContainer width='page'>
        <h2
          id='product-close-heading'
          className='marketing-type-section text-balance'
          data-wrap='editorial-title'
        >
          {close.headlineLine1} <br />
          {close.headlineLine2}
        </h2>
        <div
          className='mx-auto mt-6 w-full max-w-md'
          data-testid='product-close-claim'
        >
          <ProductClaimHandleForm
            domain={claimCard.domain}
            placeholder={claimCard.handle}
            submitLabel={claimCard.cta}
            surface='field'
            inputId='product-close-claim-handle'
            testIdPrefix='product-close'
          />
        </div>
      </MarketingContainer>
    </MarketingCtaSection>
  );
}

export function ProductLanding() {
  return (
    <MarketingPageShell className='bg-base text-primary-token'>
      <ProductHero />
      <section
        aria-label={PRODUCT_RELEASE_PREVIEW.headline.replace('\n', ' ')}
        data-testid='marketing-section-feature-split'
        data-accent='ion'
        data-marketing-owner={SECTION_OWNER}
        data-marketing-variant='phone-right'
        className='border-y border-subtle py-12 sm:py-16'
      >
        <MarketingContainer width='page'>
          <div data-testid='product-release-preview'>
            <ArtistProfileModeSwitcher adaptive={PRODUCT_RELEASE_PREVIEW} />
          </div>
        </MarketingContainer>
      </section>
      <section
        aria-labelledby='product-explore-heading'
        data-testid='product-explore-links'
        className='py-12 sm:py-16'
      >
        <MarketingContainer width='page'>
          <h2
            id='product-explore-heading'
            className='marketing-type-section text-balance'
            data-wrap='editorial-title'
          >
            Explore
          </h2>
          <ProductExploreLinks />
        </MarketingContainer>
      </section>
      <ProductClose />
    </MarketingPageShell>
  );
}
