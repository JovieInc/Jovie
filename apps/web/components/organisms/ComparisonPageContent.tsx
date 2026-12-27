import { Button } from '@jovie/ui';
import { Check, Minus } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import {
  FaqSection,
  MarketingContainer,
  MarketingHero,
} from '@/components/marketing';
import { APP_NAME } from '@/constants/app';
import type { ComparisonData } from '@/content/comparisons';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';

interface ComparisonPageContentProps {
  readonly data: ComparisonData;
}

export function ComparisonPageContent({
  data,
}: Readonly<ComparisonPageContentProps>) {
  const freeOffer = getPublicPriceClaim('free');

  return (
    <>
      <MarketingHero
        variant='left'
        className='marketing-hero-dock relative overflow-hidden'
        testId='marketing-section-hero'
        sectionVariant='left-none'
        sectionOwner='apps/web/components/organisms/ComparisonPageContent.tsx'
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
        <p className='text-sm font-medium text-tertiary-token'>Compare</p>
        <h1 className='mt-6 max-w-2xl text-4xl font-semibold tracking-tight text-balance text-primary-token sm:text-5xl'>
          {data.heroHeadline}
        </h1>
        <p className='mt-6 max-w-2xl text-lg leading-relaxed text-secondary-token'>
          {data.heroSubheadline}
        </p>
      </MarketingHero>

      <MarketingContainer width='page'>
        <MarketingContainer width='prose' className='mx-0 px-0 pb-16'>
          <section
            data-testid='marketing-section-comparison'
            data-marketing-variant='feature-matrix'
            data-marketing-owner='apps/web/components/organisms/ComparisonPageContent.tsx'
          >
            <h2 className='text-2xl font-semibold text-primary-token'>
              Feature Comparison
            </h2>
            <section
              className='mt-8 overflow-x-auto'
              aria-label={`${APP_NAME} vs ${data.competitor} feature comparison`}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region needs a keyboard entry point for native scrolling (axe scrollable-region-focusable)
              tabIndex={0}
            >
              <table className='w-full text-sm'>
                <thead>
                  <tr className='border-b border-border-primary'>
                    <th
                      scope='col'
                      className='pb-3 pr-2 text-left sm:pr-4 font-medium text-secondary-token whitespace-nowrap'
                    >
                      Feature
                    </th>
                    <th
                      scope='col'
                      className='pb-3 px-2 text-center sm:px-4 font-medium text-primary-token whitespace-nowrap'
                    >
                      {APP_NAME}
                    </th>
                    <th
                      scope='col'
                      className='pb-3 pl-2 text-center sm:pl-4 font-medium text-secondary-token whitespace-nowrap'
                    >
                      {data.competitor}
                    </th>
                  </tr>
                </thead>
                <tbody className='divide-y divide-border-primary'>
                  {data.features.map(feature => (
                    <tr key={feature.name}>
                      <th
                        scope='row'
                        className='py-3 pr-2 text-left sm:pr-4 font-normal text-secondary-token'
                      >
                        <span className='block whitespace-nowrap'>
                          {feature.name}
                        </span>
                        {feature.note && (
                          <span className='mt-1 block text-xs text-tertiary-token'>
                            {feature.note}
                          </span>
                        )}
                      </th>
                      <td className='px-2 py-3 text-center sm:px-4'>
                        {feature.jovie ? (
                          <Check
                            aria-label='Yes'
                            className='mx-auto h-4 w-4 text-accent-green'
                          />
                        ) : (
                          <Minus
                            aria-label='No'
                            className='mx-auto h-4 w-4 text-tertiary-token'
                          />
                        )}
                      </td>
                      <td className='py-3 pl-2 text-center sm:pl-4'>
                        {feature.competitor ? (
                          <Check
                            aria-label='Yes'
                            className='mx-auto h-4 w-4 text-accent-green'
                          />
                        ) : (
                          <Minus
                            aria-label='No'
                            className='mx-auto h-4 w-4 text-tertiary-token'
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </section>
        </MarketingContainer>
      </MarketingContainer>

      <MarketingContainer width='page'>
        <MarketingContainer width='prose' className='mx-0 px-0 pb-16'>
          <section
            data-testid='marketing-section-cta'
            data-marketing-variant='final-single-claim'
            data-marketing-owner='apps/web/components/organisms/ComparisonPageContent.tsx'
          >
            <h2 className='text-2xl font-semibold text-primary-token'>
              The Bottom Line
            </h2>
            <p className='mt-4 text-base leading-relaxed text-secondary-token'>
              {data.bottomLine}
            </p>
            <div className='mt-8'>
              <Button asChild variant='primary' size='lg'>
                <Link
                  href={freeOffer.ctaHref}
                  data-claim-id='jovie.free-profile'
                >
                  {freeOffer.ctaLabel}
                </Link>
              </Button>
            </div>
          </section>
        </MarketingContainer>
      </MarketingContainer>

      <MarketingContainer width='page'>
        <MarketingContainer width='prose' className='mx-0 px-0 '>
          <FaqSection
            className='pb-24'
            items={data.faq}
            sectionVariant='objection-handler'
            headingClassName='text-2xl font-semibold tracking-tight text-primary-token'
          />
        </MarketingContainer>
      </MarketingContainer>
    </>
  );
}
