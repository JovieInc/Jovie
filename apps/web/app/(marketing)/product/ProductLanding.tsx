import { HomepageHeroCanvas } from '@/components/homepage/hero-light/HomepageHeroCanvas';
import { MarketingContainer, MarketingPageShell } from '@/components/marketing';
import { ArtistProfileSectionHeader } from '@/components/marketing/artist-profile/ArtistProfileSectionHeader';
import { ArtistProfileSectionShell } from '@/components/marketing/artist-profile/ArtistProfileSectionShell';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import { MarketingCtaSection } from '@/components/site/MarketingCtaSection';
import { CONNECTED_COMPONENTS_COPY } from '@/data/connectedComponentsCopy';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { PRODUCT_COPY } from '@/data/productCopy';
import { getProductShot } from '@/lib/screenshots/product-shots';
import { ProductClaimHandleForm } from './ProductClaimHandleForm';
import { ProductExploreLinks } from './ProductExploreLinks';
import './ProductLanding.css';

/**
 * One picture: the release page beside the profile that features it. Both are
 * renders of the real pages with the shared demo artist, cropped to the part
 * that holds the release.
 */
function ProductPages() {
  const { pages } = PRODUCT_COPY;

  return (
    <ArtistProfileSectionShell
      sectionId='product-gallery'
      sectionVariant='release-rail'
      sectionOwner='apps/web/app/(marketing)/product/ProductLanding.tsx'
      sectionOccurrence='connected-pages'
      penContractId={
        MARKETING_PEN_CONTRACT_IDS.section.productGalleryReleaseRail
      }
    >
      <ArtistProfileSectionHeader
        align='left'
        headline={CONNECTED_COMPONENTS_COPY.headline}
        body={CONNECTED_COMPONENTS_COPY.intro}
      />
      <div
        className='product-pages__stage'
        data-accent='ion'
        data-testid='product-pages-stage'
      >
        {pages.shots.map(id => {
          const shot = getProductShot(id);
          return (
            <ImageryStage
              key={id}
              src={shot.webp}
              alt={shot.alt}
              width={shot.width}
              height={shot.height}
              loading='lazy'
              unoptimized
              className='product-pages__phone marketing-rounded-frame'
            />
          );
        })}
      </div>
    </ArtistProfileSectionShell>
  );
}

function ProductClose() {
  const { claimCard, close } = PRODUCT_COPY;

  return (
    <MarketingCtaSection
      className='product-close'
      data-testid='marketing-section-cta'
      data-marketing-variant='editorial-search'
      data-marketing-owner='apps/web/app/(marketing)/product/ProductLanding.tsx'
      aria-labelledby='product-close-heading'
    >
      <MarketingContainer width='page'>
        {/* ui-casing-allow: marketing display headline */}
        <h2
          id='product-close-heading'
          className='product-close__headline text-balance text-primary-token'
          data-wrap='editorial-title'
        >
          {close.headlineLine1} <br />
          {close.headlineLine2}
        </h2>
        <div
          className='product-close__actions'
          data-testid='product-close-claim'
        >
          <ProductClaimHandleForm
            domain={claimCard.domain}
            placeholder={claimCard.handle}
            submitLabel={claimCard.cta}
            inputId='product-close-claim-handle'
            testIdPrefix='product-close'
          />
        </div>
      </MarketingContainer>
    </MarketingCtaSection>
  );
}

/**
 * Product pages use the shader treatment: the same locked-light field and
 * scroll-linked card the shared hero canvas ships. The cinematic treatment
 * belongs to the company homepage; both read one design system.
 */
export function ProductLanding() {
  const { hero, claimCard } = PRODUCT_COPY;

  return (
    <MarketingPageShell className='bg-base text-primary-token'>
      <HomepageHeroCanvas
        headingId='product-hero-heading'
        headingTestId='product-hero-heading'
        headline={hero.headline}
        subhead={hero.support}
        claim={{
          domain: claimCard.domain,
          placeholder: claimCard.handle,
          action: claimCard.cta,
        }}
        supportNote={claimCard.proof}
        profile={hero.profile}
        sectionOwner='apps/web/app/(marketing)/product/ProductLanding.tsx'
        sectionVariant='split-claim-card'
        claimTestId='product-claim-card'
        claimInputId='product-handle-input'
        claimTestIdPrefix='product'
        claimSubmitTestId='product-claim-cta'
      />
      <ProductPages />
      <ProductExploreLinks />
      <ProductClose />
    </MarketingPageShell>
  );
}
