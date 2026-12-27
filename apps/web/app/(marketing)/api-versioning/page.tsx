import type { Metadata } from 'next';
import Image from 'next/image';
import { MarketingContainer } from '@/components/marketing';
import { MarketingDocHeading } from '@/components/marketing/MarketingDocHeading';
import { MarketingInlineLink } from '@/components/marketing/MarketingInlineLink';
import { MarketingRouteImageHero } from '@/components/marketing/MarketingRouteImageHero';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { API_VERSIONING_POLICY_TITLE } from '@/data/marketing/developerDocsCopy';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { apiVersioningSeo } from '@/data/marketing/routeSeo';
import {
  PUBLIC_ARTIST_API_OPENAPI_URL,
  PUBLIC_ARTIST_API_POLICY_URL,
  PUBLIC_ARTIST_API_REFERENCE_URL,
  PUBLIC_ARTIST_API_VERSION,
} from '@/lib/api/v1/contract';
import { buildBreadcrumbSchema } from '@/lib/constants/schemas';

export const revalidate = false;

const PAGE_URL = PUBLIC_ARTIST_API_POLICY_URL;

const DESCRIPTION =
  // ui-casing-allow: metadata sentence with API lifecycle terms
  'The canonical lifecycle policy for Jovie’s public artist API: URL versioning, active v1 status, and future Deprecation or Sunset signals.';

export const metadata: Metadata = buildMarketingMetadata(
  apiVersioningSeo(DESCRIPTION)
);

const BREADCRUMB_SCHEMA = buildBreadcrumbSchema([
  { name: APP_NAME, url: BASE_URL },
  { name: 'API versioning policy', url: PAGE_URL },
]);

export default function ApiVersioningPage() {
  return (
    <>
      <script type='application/ld+json'>{BREADCRUMB_SCHEMA}</script>

      <MarketingRouteImageHero
        id='api-versioning'
        accent='pink'
        eyebrow={
          <p className='text-sm font-medium text-tertiary-token'>
            Public API policy
          </p>
        }
        title={API_VERSIONING_POLICY_TITLE}
        lede={
          <>
            The canonical lifecycle contract for Jovie&apos;s public artist API.
            It explains how versions change and how genuine retirement will be
            signaled.
          </>
        }
        media={
          <Image
            src='/images/hero/api-versioning-hero.webp'
            alt=''
            fill
            sizes='100vw'
            priority
          />
        }
      />

      <MarketingContainer width='page'>
        <MarketingContainer width='prose' className='mx-0 px-0 pb-20 sm:pb-28'>
          <div className='space-y-16'>
            <section aria-labelledby='versioning-heading'>
              <MarketingDocHeading id='versioning-heading'>
                Versioning
              </MarketingDocHeading>
              <p className='mt-4 text-base leading-relaxed text-secondary-token'>
                Jovie uses URL versioning. The current public artist API is{' '}
                <code>/api/v{PUBLIC_ARTIST_API_VERSION.split('.')[0]}</code>,
                served from <code>{BASE_URL}</code>. Additive fields and
                backward-compatible changes remain within the active version;
                breaking request or response changes receive a new major URL
                version.
              </p>
            </section>

            <section aria-labelledby='lifecycle-heading'>
              <MarketingDocHeading id='lifecycle-heading'>
                Deprecation And Sunset Signals
              </MarketingDocHeading>
              <p className='mt-4 text-base leading-relaxed text-secondary-token'>
                Version <code>v1</code> is active and is not deprecated. No
                retirement date is scheduled. Current v1 responses intentionally
                omit <code>Deprecation</code> and <code>Sunset</code> headers;
                the discovery link to this page is policy documentation only and
                does not retire the active version.
              </p>
              <p className='mt-4 text-base leading-relaxed text-secondary-token'>
                Before a genuinely deprecated version is removed, Jovie will
                publish migration guidance on this page and signal the change
                with the RFC 9745 <code>Deprecation</code> header and a{' '}
                <code>Link</code> relation to the guidance. When a dated
                retirement window is announced, responses will also carry an RFC
                8594 <code>Sunset</code> HTTP-date. These signals are emitted
                only for the affected deprecated version.
              </p>
            </section>

            <section aria-labelledby='contract-heading'>
              <MarketingDocHeading id='contract-heading'>
                Machine-readable Contract
              </MarketingDocHeading>
              <p className='mt-4 text-base leading-relaxed text-secondary-token'>
                The{' '}
                <MarketingInlineLink href={PUBLIC_ARTIST_API_OPENAPI_URL}>
                  OpenAPI 3.1 contract
                </MarketingInlineLink>{' '}
                carries the same versioning policy in its{' '}
                <code>x-jovie-versioning</code> extension. The{' '}
                <MarketingInlineLink href={PUBLIC_ARTIST_API_REFERENCE_URL}>
                  API reference
                </MarketingInlineLink>{' '}
                covers request details, rate limits, and examples.
              </p>
            </section>
          </div>
        </MarketingContainer>
      </MarketingContainer>
    </>
  );
}
