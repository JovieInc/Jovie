import {
  MarketingContainer,
  MarketingFeatureHero,
  MarketingPageShell,
} from '@/components/marketing';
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

/** The real Releases screen; each screen size loads only its own layout. */
function ProductHero() {
  const { hero, claimCard } = PRODUCT_COPY;
  const desktop = getProductShot(hero.shots.desktop);
  const phone = getProductShot(hero.shots.phone);

  return (
    <MarketingFeatureHero
      kind='wide'
      stageFit='screen'
      headingId='product-hero-heading'
      owner='apps/web/app/(marketing)/product/ProductLanding.tsx'
      title={hero.headline}
      support={hero.support}
      primaryCta={
        <div className='product-hero__claim' data-testid='product-claim-card'>
          <ProductClaimHandleForm
            domain={claimCard.domain}
            placeholder={claimCard.handle}
            submitLabel={claimCard.cta}
          />
          <p className='text-sm text-secondary-token'>{claimCard.proof}</p>
        </div>
      }
      mediaTestId='product-hero-stage'
    >
      <picture>
        <source
          media='(min-width: 768px)'
          srcSet={desktop.webp}
          width={desktop.width}
          height={desktop.height}
        />
        <ImageryStage
          src={phone.webp}
          alt={phone.alt}
          width={phone.width}
          height={phone.height}
          loading='eager'
          fetchPriority='high'
          unoptimized
          className='product-hero__screen marketing-rounded-frame'
        />
      </picture>
    </MarketingFeatureHero>
  );
}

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

export function ProductLanding() {
  return (
    <MarketingPageShell className='bg-base text-primary-token'>
      <ProductHero />
      <ProductPages />
      <ProductExploreLinks />
      <ProductClose />
    </MarketingPageShell>
  );
}
