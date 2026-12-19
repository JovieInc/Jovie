import { Button } from '@jovie/ui';
import Image from 'next/image';
import Link from 'next/link';
import {
  FaqSection,
  MarketingContainer,
  MarketingHero,
} from '@/components/marketing';
import { MarketingJsonLd } from '@/components/marketing/MarketingJsonLd';
import { APP_NAME } from '@/constants/app';
import { getAlternative, getAlternativeSlugs } from '@/content/alternatives';
import { alternativeSeo } from '@/data/marketing/routeSeo';
import {
  defineSlugMarketingRoute,
  type SlugMarketingRouteProps,
} from '@/data/marketing/slugRoute';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';
import { buildBreadcrumbSchema, buildFaqSchema } from '@/lib/constants/schemas';

const alternativeRoute = defineSlugMarketingRoute({
  basePath: '/alternatives',
  getEntry: getAlternative,
  getSlugs: getAlternativeSlugs,
  seo: alternativeSeo,
});

export const revalidate = false;

export const generateStaticParams = alternativeRoute.generateStaticParams;

export const generateMetadata = alternativeRoute.generateMetadata;

export default async function AlternativesPage(props: SlugMarketingRouteProps) {
  const data = await alternativeRoute.resolve(props);
  const freeOffer = getPublicPriceClaim('free');

  return (
    <>
      <MarketingJsonLd
        schemas={[
          buildFaqSchema(data.faq),
          buildBreadcrumbSchema(alternativeRoute.breadcrumbTrail(data)),
        ]}
      />

      <MarketingHero
        variant='left'
        className='marketing-hero-dock relative overflow-hidden'
        testId='marketing-section-hero'
        sectionVariant='left-none'
        sectionOwner='apps/web/app/(marketing)/alternatives/[slug]/page.tsx'
      >
        <div className='absolute inset-0 -z-10' aria-hidden='true'>
          <Image
            fill
            priority
            sizes='100vw'
            src={data.heroImage.src}
            alt={data.heroImage.alt}
            className='object-cover opacity-25'
          />
          <div className='absolute inset-0 bg-gradient-to-b from-base via-(--color-bg-base)/70 to-base' />
        </div>
        <p className='text-sm font-medium text-tertiary-token'>Alternative</p>
        <h1 className='mt-6 max-w-2xl text-4xl font-semibold leading-tight tracking-tight text-balance text-primary-token sm:text-5xl line-clamp-2'>
          {data.heroHeadline}
        </h1>
        <p className='mt-6 max-w-2xl text-lg leading-relaxed text-secondary-token'>
          {data.heroSubheadline}
        </p>
      </MarketingHero>

      {/* Why Switch */}
      <MarketingContainer width='prose' className='pb-16'>
        <section
          data-testid='marketing-section-content-prose'
          data-marketing-variant='article-body'
          data-marketing-owner='apps/web/app/(marketing)/alternatives/[slug]/page.tsx'
        >
          <h2 className='text-2xl font-semibold text-primary-token line-clamp-2'>
            Why Consider A Different Profile
          </h2>
          <ul className='mt-6 space-y-4'>
            {data.whySwitch.map(reason => (
              <li
                key={reason.text}
                className='flex gap-3 text-base leading-relaxed text-secondary-token'
              >
                <span className='mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-accent-token' />
                {reason.text}
              </li>
            ))}
          </ul>
        </section>
      </MarketingContainer>

      {/* Highlights */}
      <MarketingContainer width='prose' className='pb-16'>
        <section
          data-testid='marketing-section-feature-grid'
          data-marketing-variant='two-column-text'
          data-marketing-owner='apps/web/app/(marketing)/alternatives/[slug]/page.tsx'
        >
          <h2 className='text-2xl font-semibold text-primary-token line-clamp-2'>
            What You Get With {APP_NAME}
          </h2>
          <div className='mt-6 grid gap-8 sm:grid-cols-2'>
            {data.highlights.map(highlight => (
              <div key={highlight.title}>
                <h3 className='font-medium text-primary-token'>
                  {highlight.title}
                </h3>
                <p className='mt-2 text-sm leading-relaxed text-secondary-token'>
                  {highlight.description}
                </p>
              </div>
            ))}
          </div>
        </section>
      </MarketingContainer>

      {/* CTA */}
      <MarketingContainer width='prose' className='pb-16'>
        <section
          data-testid='marketing-section-cta'
          data-marketing-variant='final-single-claim'
          data-marketing-owner='apps/web/app/(marketing)/alternatives/[slug]/page.tsx'
        >
          <div className='rounded-xl border border-border-primary bg-surface-secondary p-8 text-center'>
            <h2 className='text-xl font-semibold text-primary-token line-clamp-2'>
              Start With A Free {APP_NAME} Profile
            </h2>
            <p
              className='mt-2 text-sm text-secondary-token'
              data-claim-id='jovie.free-profile'
            >
              {freeOffer.note}
            </p>
            <Button asChild variant='primary' size='lg' className='mt-6'>
              <Link href={freeOffer.ctaHref} data-claim-id='jovie.free-profile'>
                {freeOffer.ctaLabel}
              </Link>
            </Button>
          </div>
        </section>
      </MarketingContainer>

      {/* FAQ */}
      <FaqSection
        items={data.faq}
        sectionVariant='objection-handler' /* copy-lint-allow: objection */
        headingClassName='text-2xl font-semibold tracking-tight text-primary-token'
      />
    </>
  );
}
