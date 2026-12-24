import { Button, Link as UiLink } from '@jovie/ui';
import { ArrowDownToLine } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { FaqSection, MarketingContainer } from '@/components/marketing';
import { MarketingPhoneImage } from '@/components/marketing/MarketingPhoneImage';
import { MarketingFooterCta } from '@/components/site/MarketingFooterCta';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { DOWNLOAD_COPY } from '@/data/downloadCopy';
import { marketingOgImage } from '@/data/marketingOgCards';
import { buildBreadcrumbSchema, buildFaqSchema } from '@/lib/constants/schemas';
import { MAC_APP_SUPPORT } from '@/lib/desktop/mac-compatibility';
import { documentTitle } from '@/lib/seo/document-title';
import './download.css';

export const revalidate = false;

const DOWNLOAD_URL = '/api/desktop/download';
const DESKTOP_RELEASES_HTML_URL = 'https://github.com/JovieInc/Jovie/releases';

const INSTALL_FACTS = [
  { label: 'Operating System', value: MAC_APP_SUPPORT.minimumMacOSLabel },
  ...DOWNLOAD_COPY.installFacts,
];

/**
 * One app screen, captured from the real components at both sizes. Each
 * capture is hidden at the other size and asks for its smallest file there.
 */
function DownloadShot({
  desktop,
  phone,
  alt,
  priority,
}: Readonly<{
  desktop: string;
  phone: string;
  alt: string;
  priority?: boolean;
}>) {
  return (
    <>
      <MarketingPhoneImage
        scenarioId={desktop}
        altOverride={alt}
        priority={priority}
        sizes='(min-width: 1440px) 1300px, (min-width: 640px) 92vw, 1px'
        className='hidden w-full sm:block'
      />
      <MarketingPhoneImage
        scenarioId={phone}
        altOverride={alt}
        priority={priority}
        sizes='(min-width: 640px) 1px, 92vw'
        className='download-phone-shot w-full sm:hidden'
      />
    </>
  );
}

export const metadata: Metadata = {
  title: documentTitle(DOWNLOAD_COPY.metadata.title),
  description: DOWNLOAD_COPY.metadata.description,
  alternates: {
    canonical: `${BASE_URL}/download`,
  },
  openGraph: {
    title: `Download ${APP_NAME}`,
    description: DOWNLOAD_COPY.metadata.socialDescription,
    url: `${BASE_URL}/download`,
    type: 'website',
    images: [marketingOgImage('download')],
  },
  twitter: {
    card: 'summary_large_image',
    title: `Download ${APP_NAME}`,
    description: DOWNLOAD_COPY.metadata.socialDescription,
    images: [marketingOgImage('download').url],
  },
};

const FAQ_SCHEMA = buildFaqSchema([...DOWNLOAD_COPY.faq]);
const BREADCRUMB_SCHEMA = buildBreadcrumbSchema([
  { name: APP_NAME, url: BASE_URL },
  { name: 'Download', url: `${BASE_URL}/download` },
]);

const muted = 'text-secondary-token';
const soft = 'text-tertiary-token';
const legalLinkClassName =
  'underline underline-offset-2 decoration-(--color-border-default) transition-colors duration-subtle ease-subtle hover:text-secondary-token';

/**
 * /download — reuses MarketingContainer, homepage-section-eyebrow,
 * public-action-*, Button, and FaqSection. No page-scoped
 * download CSS class layer (JOV-3872).
 */
export default function DownloadPage() {
  return (
    <>
      <script type='application/ld+json'>{FAQ_SCHEMA}</script>
      <script type='application/ld+json'>{BREADCRUMB_SCHEMA}</script>

      <div
        data-page='download'
        className='marketing-hero-dock marketing-hero-dock--inset overflow-x-clip bg-(--system-b-cinematic-black) text-(--system-b-text-primary)'
      >
        <section
          aria-labelledby='download-hero-heading'
          data-testid='marketing-section-hero'
          data-marketing-variant='split-screenshot-right'
          data-marketing-owner='apps/web/app/(marketing)/download/page.tsx'
        >
          <div className='relative flex flex-col overflow-hidden pt-28 sm:pt-32'>
            <MarketingContainer
              width='page'
              className='relative z-3 flex flex-col'
            >
              {/* Copy first, then one Mac shot at full container width so the
                  app's own type stays legible. No second device on top. */}
              <div className='grid items-start gap-12 pb-16 sm:pb-20 lg:gap-16 lg:pb-24'>
                <div className='max-w-xl max-sm:min-h-103'>
                  <p className='homepage-section-eyebrow'>
                    {DOWNLOAD_COPY.eyebrow}
                  </p>
                  <h1
                    id='download-hero-heading'
                    className='mt-5 min-h-18 text-balance text-4xl font-bold leading-none tracking-normal text-(--system-b-text-primary) line-clamp-2 sm:min-h-30 sm:text-6xl lg:text-5xl xl:text-6xl'
                  >
                    {DOWNLOAD_COPY.headline}
                  </h1>
                  <p
                    className={`mt-6 max-w-xl text-balance text-lg leading-relaxed tracking-normal ${muted}`}
                  >
                    {DOWNLOAD_COPY.hero}
                  </p>
                  <div className='mt-8 flex flex-wrap items-center gap-3'>
                    <Button
                      asChild
                      variant='primary'
                      size='lg'
                      className='gap-2 px-6 text-mid font-semibold'
                    >
                      <a
                        href={DOWNLOAD_URL}
                        data-analytics-event='download_mac_dmg'
                        data-analytics-source='download_page_hero'
                      >
                        <ArrowDownToLine
                          className='size-4'
                          aria-hidden='true'
                        />
                        {DOWNLOAD_COPY.heroDownload}
                      </a>
                    </Button>
                  </div>
                </div>

                <div className='relative'>
                  <div className='marketing-lit-focal' aria-hidden='true' />
                  <div
                    className='marketing-rounded-frame marketing-lit-enter relative border border-subtle'
                    data-testid='download-desktop-screenshot'
                  >
                    <DownloadShot
                      desktop='audience-overview-desktop'
                      phone='audience-overview-mobile'
                      alt={DOWNLOAD_COPY.shots.audience}
                      priority
                    />
                  </div>
                </div>
              </div>
            </MarketingContainer>
          </div>
        </section>

        <section
          aria-labelledby='download-workspace-heading'
          data-testid='download-workspace'
        >
          <MarketingContainer width='page' className='py-12 sm:py-16 lg:py-24'>
            <div className='sm:text-center'>
              <h2
                data-wrap='editorial-title'
                className='marketing-type-section text-balance text-primary-token'
                id='download-workspace-heading'
              >
                {DOWNLOAD_COPY.workflowTitle}
              </h2>
              <p className='marketing-type-lede mt-4 text-balance text-secondary-token'>
                {DOWNLOAD_COPY.workflowLead}
              </p>
            </div>
            <div
              className='download-shot marketing-rounded-frame mt-10 sm:mt-14'
              data-testid='download-releases-screenshot'
            >
              <DownloadShot
                desktop='release-catalog-desktop'
                phone='release-catalog-mobile'
                alt={DOWNLOAD_COPY.shots.releases}
              />
            </div>
          </MarketingContainer>
        </section>

        <section
          aria-labelledby='download-install-heading'
          data-testid='download-install-details'
        >
          <MarketingContainer
            width='page'
            className='py-12 sm:py-16 sm:text-center lg:py-24'
          >
            <h2
              data-wrap='editorial-title'
              className='marketing-type-section text-balance text-primary-token'
              id='download-install-heading'
            >
              {DOWNLOAD_COPY.installTitle}
            </h2>
            <p className='marketing-type-lede mt-4 text-balance text-secondary-token'>
              {DOWNLOAD_COPY.installLead}
            </p>
            <dl className='mt-10 grid gap-3 text-base text-secondary-token'>
              {INSTALL_FACTS.map(fact => (
                <div key={fact.label}>
                  <dt className='sr-only'>{fact.label}</dt>
                  <dd>{fact.value}</dd>
                </div>
              ))}
            </dl>
            <a
              href={DESKTOP_RELEASES_HTML_URL}
              target='_blank'
              rel='noopener noreferrer'
              className='focus-ring-themed mt-8 inline-flex min-h-11 items-center rounded-full text-sm text-secondary-token underline-offset-4 hover:text-primary-token hover:underline'
            >
              {DOWNLOAD_COPY.releasesAction}
            </a>
          </MarketingContainer>
        </section>

        <MarketingContainer width='page' className='py-12 sm:py-16'>
          <FaqSection
            sectionVariant='objection-handler' /* copy-lint-allow: objection */
            items={DOWNLOAD_COPY.faq}
            heading={DOWNLOAD_COPY.faqHeading}
            headingClassName='marketing-type-section text-primary-token sm:text-center'
            className='mx-auto w-full max-w-3xl'
            analyticsEventName='download_faq_opened'
            analyticsProperties={{ source: 'download' }}
          />
        </MarketingContainer>

        <MarketingFooterCta
          sectionVariant='final-single-claim'
          ctaLabel={DOWNLOAD_COPY.footerCta}
          ctaHref={DOWNLOAD_URL}
          ctaAnalyticsEvent='download_mac_dmg'
          ctaAnalyticsSource='download_page_footer'
          prefetch={false}
          className='bg-transparent'
        />

        <MarketingContainer width='page' className='py-8 sm:text-center'>
          <p className={`text-xs leading-5 ${soft}`}>
            {DOWNLOAD_COPY.legal.hosted}{' '}
            <a
              href={DESKTOP_RELEASES_HTML_URL}
              target='_blank'
              rel='noopener noreferrer'
              className={legalLinkClassName}
            >
              {DOWNLOAD_COPY.legal.hostLabel}
            </a>
            . {DOWNLOAD_COPY.legal.agree} {APP_NAME}{' '}
            <UiLink asChild variant='inline' className={legalLinkClassName}>
              <Link href={APP_ROUTES.LEGAL_TERMS}>
                {DOWNLOAD_COPY.legal.terms}
              </Link>
            </UiLink>{' '}
            {DOWNLOAD_COPY.legal.and}{' '}
            <UiLink asChild variant='inline' className={legalLinkClassName}>
              <Link href={APP_ROUTES.LEGAL_PRIVACY}>
                {DOWNLOAD_COPY.legal.privacy}
              </Link>
            </UiLink>
            .
          </p>
        </MarketingContainer>
      </div>
    </>
  );
}
