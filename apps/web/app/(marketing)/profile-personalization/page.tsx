import { Button } from '@jovie/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { MarketingContainer } from '@/components/marketing';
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

const PROFILE_BENEFITS = [
  {
    title: 'Welcome returning visitors',
    description: 'Show people a next step based on their previous visits.',
  },
  {
    title: 'Make the next step clear',
    description:
      'Put a relevant action first so people can listen, subscribe, tip, shop for merch, or get tickets.',
  },
  {
    title: 'See what visitors do',
    description:
      'See what people view, what they click, and which actions they take on your profile.',
  },
  {
    title: 'Improve the next visit',
    description:
      'Jovie uses those signals to improve what your profile shows on future visits.',
  },
] as const;

const HERO_INNER_CLASS = 'relative z-3 py-16 sm:py-20 lg:py-24';

export default function ProfilePersonalizationPage() {
  return (
    <main
      data-accent='ion'
      className='marketing-hero-dock marketing-hero-dock--inset relative overflow-x-clip bg-base text-primary-token'
    >
      <section className='relative overflow-hidden'>
        <div
          aria-hidden='true'
          className='hero-glow pointer-events-none absolute inset-0'
        />
        <MarketingContainer width='page' className={HERO_INNER_CLASS}>
          <div className='max-w-3xl space-y-5'>
            <p className='text-sm font-medium tracking-tight text-muted-token'>
              Profile personalization
            </p>
            <h1 className='ai-hero-title marketing-h1-max-two-lines text-balance text-3xl font-medium leading-tight sm:text-5xl'>
              {/* ui-casing-allow: marketing display headline */}
              Put your latest work first with Jovie
            </h1>
            <p className='max-w-2xl text-pretty text-lg leading-8 text-secondary-token'>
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
        <section
          aria-labelledby='profile-benefits-heading'
          className='grid gap-4 md:grid-cols-2 xl:grid-cols-4'
        >
          <h2 id='profile-benefits-heading' className='sr-only text-balance'>
            What Your Profile Can Do
          </h2>
          {PROFILE_BENEFITS.map(({ title, description }) => (
            <article
              key={title}
              className='rounded-3xl border border-subtle bg-panel px-5 py-6'
            >
              <h3 className='text-balance text-lg font-semibold'>{title}</h3>
              <p className='mt-3 text-pretty text-sm leading-7 text-secondary-token'>
                {description}
              </p>
            </article>
          ))}
        </section>
      </MarketingContainer>
    </main>
  );
}
