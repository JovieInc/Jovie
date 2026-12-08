import type { Metadata } from 'next';
import Link from 'next/link';
import { MarketingContainer, MarketingHero } from '@/components/marketing';
import { APP_NAME, BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { getComparison, getComparisonSlugs } from '@/content/comparisons';
import { marketingOgImage } from '@/data/marketingOgCards';
import { buildBreadcrumbSchema } from '@/lib/constants/schemas';
import { documentTitle } from '@/lib/seo/document-title';
import { NOINDEX_FOLLOW_ROBOTS } from '@/lib/seo/noindex-metadata';

export const revalidate = false;

export const metadata: Metadata = {
  robots: NOINDEX_FOLLOW_ROBOTS,
  title: documentTitle('Compare'),
  description:
    'See how Jovie compares with link-in-bio and release tools you already use.',
  alternates: {
    canonical: `${BASE_URL}${APP_ROUTES.COMPARE}`,
  },
  openGraph: {
    title: `Compare | ${APP_NAME}`,
    description:
      'See how Jovie compares with link-in-bio and release tools you already use.',
    url: `${BASE_URL}${APP_ROUTES.COMPARE}`,
    type: 'website',
    images: [marketingOgImage('compare')],
  },
  twitter: {
    card: 'summary_large_image',
    images: [marketingOgImage('compare').url],
  },
};

const BREADCRUMB_SCHEMA = buildBreadcrumbSchema([
  { name: APP_NAME, url: BASE_URL },
  { name: 'Compare', url: `${BASE_URL}${APP_ROUTES.COMPARE}` },
]);

const COMPARISON_LINKS = getComparisonSlugs().flatMap(slug => {
  const data = getComparison(slug);
  if (!data) return [];
  return [
    {
      href: `${APP_ROUTES.COMPARE}/${slug}`,
      label: data.competitor,
      description: data.heroSubheadline,
    },
  ];
});

export default function CompareIndexPage() {
  return (
    <>
      <script type='application/ld+json'>{BREADCRUMB_SCHEMA}</script>

      <div className='marketing-hero-dock relative overflow-hidden'>
        <div
          aria-hidden='true'
          className='marketing-route-hero__accent marketing-route-hero__accent--purple'
        />
        <MarketingHero variant='left' className='relative z-10'>
          <p className='text-sm font-medium text-tertiary-token'>Compare</p>
          <h1 className='system-b-marketing-route-title mt-6 max-w-3xl text-primary-token line-clamp-2'>
            Compare Jovie
          </h1>
          <p className='mt-6 max-w-2xl text-lg leading-relaxed text-secondary-token'>
            Side-by-side comparisons of Jovie and familiar products. Pick one to
            see how features, fit, and pricing differ.
          </p>
        </MarketingHero>
      </div>

      <MarketingContainer width='prose' className='pb-20 sm:pb-28'>
        <section aria-labelledby='comparisons-heading'>
          <h2
            id='comparisons-heading'
            className='text-2xl font-semibold tracking-tight text-primary-token line-clamp-2'
          >
            Comparisons
          </h2>
          <ul className='mt-6 grid gap-6 sm:grid-cols-2'>
            {COMPARISON_LINKS.map(comparison => (
              <li key={comparison.href}>
                <Link
                  href={comparison.href}
                  className='text-base font-medium text-primary-token underline decoration-subtle underline-offset-4 transition-colors hover:decoration-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
                >
                  {comparison.label}
                </Link>
                <p className='mt-2 text-sm leading-relaxed text-secondary-token'>
                  {comparison.description}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </MarketingContainer>
    </>
  );
}
