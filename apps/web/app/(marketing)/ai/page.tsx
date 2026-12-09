import { Button } from '@jovie/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { MarketingContainer } from '@/components/marketing';
import { MarketingFooterCta } from '@/components/site/MarketingFooterCta';
import { APP_ROUTES } from '@/constants/routes';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import { documentTitle } from '@/lib/seo/document-title';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';
import './ai-page.css';

export const revalidate = false;

export const metadata: Metadata = {
  title: documentTitle('Put your latest work first with Jovie'),
  description:
    'Bring your latest release or upcoming show to the front of your Jovie profile.',
  robots: NOINDEX_ROBOTS,
  alternates: { canonical: APP_ROUTES.AI },
  twitter: {
    site: COMPANY_IDENTITY.xHandle,
    creator: COMPANY_IDENTITY.xHandle,
  },
};

const AI_HERO_INNER_CLASS = 'relative z-3 py-16 sm:py-20 lg:py-24';

export default function AiPage() {
  return (
    <main className='marketing-hero-dock marketing-hero-dock--inset relative overflow-x-clip bg-base text-primary-token'>
      <section className='relative overflow-hidden'>
        <div
          aria-hidden='true'
          className='hero-glow pointer-events-none absolute inset-0'
        />
        <MarketingContainer width='page' className={AI_HERO_INNER_CLASS}>
          <div className='max-w-3xl space-y-5'>
            <p className='text-sm font-medium tracking-tight text-muted-token'>
              Profile personalization
            </p>
            <h1 className='ai-hero-title marketing-h1-max-two-lines text-balance text-3xl font-medium leading-tight sm:text-5xl'>
              {/* ui-casing-allow: marketing display headline */}
              Put your latest work first with Jovie
            </h1>
            <p className='max-w-2xl text-lg leading-8 text-secondary-token'>
              Help visitors find your latest release or upcoming show. Jovie
              uses AI to decide what to feature and which action to show each
              visitor.
            </p>
            <div className='flex flex-wrap gap-3'>
              <Button asChild variant='primary'>
                <Link href={APP_ROUTES.PRICING}>See Pricing</Link>
              </Button>
              <Button asChild variant='secondary'>
                <Link href={APP_ROUTES.SUPPORT}>Contact The Team</Link>
              </Button>
            </div>
          </div>
        </MarketingContainer>
      </section>

      <MarketingContainer
        width='page'
        className='flex flex-col gap-10 pb-16 sm:pb-20 lg:pb-24'
      >
        <section className='grid gap-4 md:grid-cols-2 xl:grid-cols-4'>
          <article className='rounded-3xl border border-subtle bg-panel px-5 py-6'>
            {/* ui-casing-allow: marketing display headline */}
            <h2 className='text-lg font-semibold line-clamp-2'>
              Welcome returning visitors
            </h2>
            <p className='mt-3 text-sm leading-7 text-secondary-token'>
              Give returning visitors a next step based on what Jovie knows
              about their previous visits.
            </p>
          </article>
          <article className='rounded-3xl border border-subtle bg-panel px-5 py-6'>
            {/* ui-casing-allow: marketing display headline */}
            <h2 className='text-lg font-semibold line-clamp-2'>
              Make the next step clear
            </h2>
            <p className='mt-3 text-sm leading-7 text-secondary-token'>
              Put a relevant action up front so visitors can listen, subscribe,
              tip, shop for merch, or get tickets.
            </p>
          </article>
          <article className='rounded-3xl border border-subtle bg-panel px-5 py-6'>
            {/* ui-casing-allow: marketing display headline */}
            <h2 className='text-lg font-semibold line-clamp-2'>
              See what visitors do
            </h2>
            <p className='mt-3 text-sm leading-7 text-secondary-token'>
              See what people view, what they click, and which actions they take
              on your profile.
            </p>
          </article>
          <article className='rounded-3xl border border-subtle bg-panel px-5 py-6'>
            {/* ui-casing-allow: marketing display headline */}
            <h2 className='text-lg font-semibold line-clamp-2'>
              Improve the next visit
            </h2>
            <p className='mt-3 text-sm leading-7 text-secondary-token'>
              Jovie uses those signals to improve what your profile shows on
              future visits.
            </p>
          </article>
        </section>

        <section className='grid gap-8 rounded-4xl border border-subtle bg-panel px-6 py-8'>
          <article className='space-y-4'>
            {/* ui-casing-allow: marketing display headline */}
            <h2 className='text-2xl font-semibold tracking-tight line-clamp-2'>
              What your profile can do at launch
            </h2>
            <ul className='space-y-3 text-sm leading-7 text-secondary-token'>
              <li>
                Show a different primary action to new and recognized visitors.
              </li>
              <li>Send Spotify listeners straight to Spotify.</li>
              <li>
                See signals of interest in subscribing, tipping, and coming
                back.
              </li>
              <li>Measure what visitors do after they land on your profile.</li>
            </ul>
          </article>
        </section>
      </MarketingContainer>

      <MarketingFooterCta
        ctaLabel='See Pricing'
        ctaHref={APP_ROUTES.PRICING}
        ctaAnalyticsEvent='ai_footer_cta_pricing'
        ctaAnalyticsSource='ai_page_footer'
        prefetch={false}
      />
    </main>
  );
}
