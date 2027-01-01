import { Button } from '@jovie/ui';
import { Check, Minus } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { MarketingHero } from '@/components/marketing';
import { MarketingDocColumn } from '@/components/marketing/MarketingDocHeading';
import { APP_NAME } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import {
  type ComparisonData,
  getComparison,
  getComparisonSlugs,
} from '@/content/comparisons';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';

interface ComparisonPageContentProps {
  readonly data: Readonly<ComparisonData>;
}

const COMPARE_CTA_LABEL = 'Claim your profile';

const REVISION_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** Format YYYY-MM-DD without Date, so the server and browser print the same day. */
function formatRevisionDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  const monthName = REVISION_MONTHS[Number(month) - 1];
  if (!year || !monthName || !day) return isoDate;
  return `${monthName} ${Number(day)}, ${year}`;
}

export function ComparisonPageContent({
  data,
}: Readonly<ComparisonPageContentProps>) {
  const freeOffer = getPublicPriceClaim('free');
  const siblingLinks = getComparisonSlugs()
    .filter(slug => slug !== data.slug)
    .flatMap(slug => {
      const sibling = getComparison(slug);
      if (!sibling) return [];
      return [
        {
          slug,
          href: `${APP_ROUTES.COMPARE}/${slug}`,
          label: `Jovie vs ${sibling.competitor}`,
        },
      ];
    });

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
        <p className='text-sm font-medium text-tertiary-token'>
          <Link
            href={APP_ROUTES.COMPARE}
            className='underline-offset-4 hover:underline'
          >
            Compare
          </Link>
        </p>
        <h1 className='mt-6 max-w-2xl text-4xl font-semibold tracking-tight text-balance text-primary-token sm:text-5xl'>
          {data.heroHeadline}
        </h1>
        <p className='mt-6 max-w-2xl text-lg leading-relaxed text-secondary-token'>
          {data.heroSubheadline}
        </p>
        <p className='mt-4 text-sm text-tertiary-token'>
          Last updated:{' '}
          <time dateTime={data.revisedAt}>
            {formatRevisionDate(data.revisedAt)}
          </time>
        </p>
      </MarketingHero>

      <MarketingDocColumn width='prose' className='pb-16'>
        <section
          data-testid='marketing-section-comparison'
          data-marketing-variant='feature-matrix'
          data-marketing-owner='apps/web/components/organisms/ComparisonPageContent.tsx'
        >
          <h2 className='text-2xl font-semibold text-balance text-primary-token'>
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
      </MarketingDocColumn>

      <MarketingDocColumn width='prose' className='pb-16'>
        <section
          data-testid='marketing-section-related-comparisons'
          data-marketing-variant='sibling-links'
          data-marketing-owner='apps/web/components/organisms/ComparisonPageContent.tsx'
          aria-labelledby='related-comparisons-heading'
        >
          <h2
            id='related-comparisons-heading'
            className='text-2xl font-semibold text-balance text-primary-token'
          >
            More Comparisons
          </h2>
          <ul className='mt-6 space-y-3 text-base text-secondary-token'>
            <li>
              <Link
                href={APP_ROUTES.COMPARE}
                className='font-medium text-primary-token underline-offset-4 hover:underline'
              >
                All comparisons
              </Link>
            </li>
            {siblingLinks.map(link => (
              <li key={link.slug}>
                <Link
                  href={link.href}
                  className='font-medium text-primary-token underline-offset-4 hover:underline'
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </MarketingDocColumn>

      <MarketingDocColumn width='prose' className='pb-16'>
        <section
          data-testid='marketing-section-cta'
          data-marketing-variant='final-single-claim'
          data-marketing-owner='apps/web/components/organisms/ComparisonPageContent.tsx'
        >
          <h2 className='text-2xl font-semibold text-balance text-primary-token'>
            The Bottom Line
          </h2>
          <p className='mt-4 text-base leading-relaxed text-secondary-token'>
            {data.bottomLine}
          </p>
          <div className='mt-8'>
            <Button asChild variant='primary' size='lg'>
              <Link href={freeOffer.ctaHref} data-claim-id='jovie.free-profile'>
                {COMPARE_CTA_LABEL}
              </Link>
            </Button>
          </div>
        </section>
      </MarketingDocColumn>

      <MarketingDocColumn width='prose' className='pb-24'>
        <section
          data-marketing-section='faq'
          data-testid='marketing-section-faq'
          data-marketing-variant='objection-handler'
          data-marketing-owner='apps/web/components/organisms/ComparisonPageContent.tsx'
          data-layout-contract='visible-faq-answers'
          aria-labelledby='compare-faq-heading'
        >
          <h2
            id='compare-faq-heading'
            className='text-2xl font-semibold text-balance text-primary-token'
          >
            Frequently Asked Questions
          </h2>
          <div className='mt-10 border-y border-border-primary'>
            {data.faq.map((item, index) => (
              <div
                key={item.question}
                id={`faq-${index + 1}`}
                className='border-b border-border-primary py-6 last:border-b-0'
              >
                <h3 className='text-lg font-semibold leading-snug tracking-tight text-balance text-primary-token'>
                  {item.question}
                </h3>
                <p className='mt-3 max-w-prose text-base leading-7 text-secondary-token'>
                  {item.answer}
                </p>
              </div>
            ))}
          </div>
        </section>
      </MarketingDocColumn>
    </>
  );
}
