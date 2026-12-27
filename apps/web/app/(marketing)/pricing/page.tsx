import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LockedPlanPrice } from '@/components/features/pricing/LockedPlanPrice';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import {
  MarketingFeatureWide,
  MarketingPhoneFrame,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { ReleaseResultsBreakdown } from '@/components/organisms/release-sidebar/ReleaseResultsBreakdown';
import { MarketingCtaSection } from '@/components/site/MarketingCtaSection';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { pricingStory } from '@/data/marketing/pricingPageCopy';
import { requireClaim } from '@/lib/billing/offer/claims';
import {
  ARTIST_VISIBILITY_OFFER_CONTRACT_ID,
  getPublicPriceClaim,
  PRO_TRIAL_DURATION_DAYS,
} from '@/lib/billing/offer-truth';
import { Mark } from '@/lib/brand/primitives';
import { documentTitle } from '@/lib/seo/document-title';
import { safeJsonLdStringify } from '@/lib/utils/json-ld';
import styles from './pricing.module.css';

export const revalidate = false;

const offer = getPublicPriceClaim('pro');
const PRO_MONTHLY_PRICE = `${offer.priceLabel}/month`;
const PRICING_OG_IMAGE = `${BASE_URL}/og/default.png`;
const PRICING_TITLE = `Pricing | ${APP_NAME}`;
const PRO_NAME = offer.displayName;
const PRICING_DESCRIPTION = `${requireClaim('price.free_short')} ${PRO_NAME} is ${PRO_MONTHLY_PRICE}, self-serve.`;
const plan = PRO_NAME.replace(`${APP_NAME} `, '');
export const metadata: Metadata = {
  title: documentTitle(PRICING_TITLE),
  description: PRICING_DESCRIPTION,
  keywords: [
    'Jovie pricing',
    'Jovie profile pricing',
    'creator marketing tools',
    'audience engagement pricing',
    'link in bio platform pricing',
  ],
  openGraph: {
    title: PRICING_TITLE,
    description: PRICING_DESCRIPTION,
    url: `${BASE_URL}/pricing`,
    siteName: APP_NAME,
    type: 'website',
    images: [
      { url: PRICING_OG_IMAGE, width: 1200, height: 630, alt: PRICING_TITLE },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: PRICING_TITLE,
    description: PRICING_DESCRIPTION,
    images: [PRICING_OG_IMAGE],
  },
  robots: {
    index: true,
    follow: true,
  },
};

const pricingSchemaValidUntil = new Date(
  Date.UTC(new Date().getUTCFullYear() + 1, 11, 31)
)
  .toISOString()
  .slice(0, 10);

// Both entry points are public offers. Only the paid plan has a card.
const PRICING_SCHEMA = {
  '@context': 'https://schema.org',
  '@type': 'WebPage',
  name: PRICING_TITLE,
  description: PRICING_DESCRIPTION,
  url: `${BASE_URL}/pricing`,
  mainEntity: {
    '@type': 'ItemList',
    itemListElement: [getPublicPriceClaim('free'), offer].map(
      (claim, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        item: {
          '@type': 'Product',
          name: claim.displayName,
          offers: {
            '@type': 'Offer',
            price: String(claim.priceUsd),
            priceCurrency: 'USD',
            ...(claim.priceUsd
              ? {
                  priceValidUntil: pricingSchemaValidUntil,
                  billingIncrement: 'P1M',
                }
              : {}),
            availability: 'https://schema.org/InStock',
            url: new URL(
              claim.priceUsd ? offer.ctaHref : APP_ROUTES.START,
              BASE_URL
            ).toString(),
          },
        },
      })
    ),
  },
};
const cadence = requireClaim('billing.pricing_cadence');
const copy = pricingStory(
  plan,
  offer.priceLabel,
  PRO_TRIAL_DURATION_DAYS,
  cadence
);
// Ivo Lindqvist's launch report from the approved JOV-17979 demo.
const ivoReport = {
  timeZone: 'Europe/Stockholm',
  throughDay: 7,
  complete: true,
  taps: [
    { provider: 'spotify', taps: 412 },
    { provider: 'apple_music', taps: 187 },
    { provider: 'youtube_music', taps: 96 },
    { provider: 'soundcloud', taps: 31 },
    { provider: 'tidal', taps: 8 },
  ],
};

function StartFree() {
  return (
    <Link className={styles.start} href={APP_ROUTES.START}>
      <span>{copy.start}</span>
    </Link>
  );
}

const owner = 'apps/web/app/(marketing)/pricing/page.tsx';

export default function PricingPage() {
  return (
    <div className={styles.story} data-accent='ion'>
      <script type='application/ld+json'>
        {safeJsonLdStringify(PRICING_SCHEMA)}
      </script>
      <section
        data-offer-contract={ARTIST_VISIBILITY_OFFER_CONTRACT_ID}
        data-accent='true'
        className={styles.hero}
        data-testid='marketing-pricing-plan-pro'
      >
        <MarketingWords
          hero
          headingId='pricing-title'
          title={copy.headline}
          support={`${copy.keep}\n${copy.fallback}`}
        />
        <div className={styles.card}>
          <strong>{PRO_NAME}</strong>
          <div className={styles.price}>
            <LockedPlanPrice price={offer.priceLabel} cadence={cadence} />
          </div>
          <p data-testid='pricing-trial-note'>
            {requireClaim('trial.pricing_card')}
          </p>
          <StartFree />
          <ul>
            {copy.benefits.map(([title, detail]) => (
              <li key={title}>
                {title}
                <span>{detail}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.ready}>
          {copy.ready} <Link href={offer.ctaHref}>{copy.buy}</Link>
        </div>
        <small>{requireClaim('billing.pricing_cancel')}</small>
      </section>
      <div className={styles.countdown}>
        <MarketingFeatureWide
          owner={owner}
          headingId='pricing-countdown'
          title={copy.countdown.title}
          support={copy.countdown.body}
        >
          <MarketingPhoneFrame className={styles.phone}>
            <div className={styles.controls} aria-hidden='true'>
              <ChevronLeft size={13} />
              <Mark size={14} />
            </div>
            <ImageryStage
              src='/images/marketing/ivo-countdown-blue.webp'
              width={672}
              height={1210}
              alt={copy.alt}
              sizes='(max-width: 390px) 92vw, 358px'
            />
          </MarketingPhoneFrame>
        </MarketingFeatureWide>
      </div>
      <div className={styles.results}>
        <MarketingFeatureWide
          owner={owner}
          headingId='pricing-results'
          title={copy.results.title}
          support={copy.results.body}
        >
          <div className={styles.report}>
            <h3 className='text-balance'>{copy.report}</h3>
            <ReleaseResultsBreakdown
              release={{ providers: [] }}
              report={ivoReport}
              showTimeZone={false}
            />
          </div>
        </MarketingFeatureWide>
      </div>
      <MarketingCtaSection
        className={`story-close ${styles.close}`}
        aria-labelledby='pricing-close'
        sectionVariant='plan-actions'
        data-marketing-owner={owner}
        data-pen-contract={MARKETING_PEN_CONTRACT_IDS.section.cta}
      >
        <MarketingWords
          headingId='pricing-close'
          title={
            <>
              {copy.closing[0]} <span>{copy.closing[1]}</span>
            </>
          }
          support={requireClaim('trial.pricing_close')}
        />
        <StartFree />
      </MarketingCtaSection>
    </div>
  );
}
