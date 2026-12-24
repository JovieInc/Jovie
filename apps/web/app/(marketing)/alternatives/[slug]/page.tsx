import { Button } from '@jovie/ui';
import Image from 'next/image';
import Link from 'next/link';
import {
  FaqSection,
  MarketingContainer,
  MarketingHero,
} from '@/components/marketing';
import { BASE_URL } from '@/constants/app';
import {
  type AlternativeData,
  getAlternative,
  getAlternativeSlugs,
} from '@/content/alternatives';
import { ALTERNATIVE_PAGE_COPY } from '@/data/marketing/alternativePageCopy';
import {
  alternativeSeo,
  editorialEntrySchemas,
} from '@/data/marketing/routeSeo';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';
import { editorialEntryRoute } from '../../editorial-entry-route';

export const revalidate = false;

const route = editorialEntryRoute({
  slugs: getAlternativeSlugs,
  find: getAlternative,
  seo: alternativeSeo,
  schemas: data =>
    editorialEntrySchemas(data, `${BASE_URL}/alternatives/${data.slug}`),
});

export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;

export default route.page(data => <AlternativeEntryBody data={data} />);

function AlternativeEntryBody({ data }: Readonly<{ data: AlternativeData }>) {
  const freeOffer = getPublicPriceClaim('free');

  return (
    <>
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
            {ALTERNATIVE_PAGE_COPY.whySwitchHeading}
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
            {ALTERNATIVE_PAGE_COPY.featuresHeading}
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
              {ALTERNATIVE_PAGE_COPY.ctaHeading}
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
