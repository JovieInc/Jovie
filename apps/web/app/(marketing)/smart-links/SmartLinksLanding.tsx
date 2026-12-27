import { Button } from '@jovie/ui';
import Link from 'next/link';
import {
  MarketingContainer,
  MarketingFeatureHero,
  MarketingPageShell,
} from '@/components/marketing';
import { resolveMarketingAuthPrefetch } from '@/data/marketing/authEntryPrefetch';
import {
  LIVE_EXAMPLE_HREF,
  SMART_LINKS_PAGE_COPY,
} from '@/data/marketing/smartLinksPageCopy';
import { getSmartLinkCreateIntent } from '@/data/marketingCtaIntents';
import { getSmartLinksHeroCopy } from '@/data/smartLinksHeroCopy';
import { isCodeFlagEnabled } from '@/lib/flags/code-flags';
import { SmartLinksDemo } from './SmartLinksDemo';
import {
  SmartLinksBackdrop,
  SmartLinksReleaseProvider,
} from './SmartLinksRelease';

const STEP_BODIES = [
  'Artwork and artist come first. Every available music app lives in one dial.',
  'Pick a service once. Stream Now follows that choice.',
  'Your choice follows the next release. You can always switch.',
] as const;

export function SmartLinksLanding() {
  const hero = getSmartLinksHeroCopy(
    isCodeFlagEnabled('MARKETING_GENERIC_CREATOR_NAV')
  );
  const createSmartLink = getSmartLinkCreateIntent();

  return (
    <MarketingPageShell className='bg-base text-primary-token'>
      <SmartLinksReleaseProvider>
        <MarketingFeatureHero
          kind='phone'
          headingId='smart-links-title'
          owner='apps/web/app/(marketing)/smart-links/SmartLinksLanding.tsx'
          title={hero.title}
          support={hero.intro}
          primaryCta={createSmartLink}
          quietLink={{
            href: LIVE_EXAMPLE_HREF,
            label: SMART_LINKS_PAGE_COPY.liveExampleLabel,
            prefetch: false,
          }}
          mediaTestId='smart-links-stage'
          backdrop={<SmartLinksBackdrop />}
        >
          <SmartLinksDemo />
        </MarketingFeatureHero>
      </SmartLinksReleaseProvider>

      <section
        id='how-it-works'
        aria-labelledby='smart-links-how'
        data-accent='ion'
        className='py-16 sm:py-22'
        data-testid='marketing-section-how-it-works'
        data-marketing-variant='3-step-strip'
        data-marketing-owner='apps/web/app/(marketing)/smart-links/SmartLinksLanding.tsx'
      >
        <MarketingContainer width='page'>
          <h2
            id='smart-links-how'
            className='text-balance line-clamp-2 text-3xl font-semibold tracking-tight sm:text-4xl'
          >
            {hero.howTitle}
          </h2>
          <div className='mt-10 grid gap-6 md:grid-cols-3'>
            {hero.stepTitles.map((title, index) => (
              <article key={title}>
                <h3 className='text-balance text-lg font-semibold'>{title}</h3>
                <p className='mt-3 text-sm leading-6 text-secondary-token'>
                  {STEP_BODIES[index]}
                </p>
              </article>
            ))}
          </div>
        </MarketingContainer>
      </section>

      <section
        aria-labelledby='smart-links-cta'
        className='py-16 sm:py-22'
        data-testid='marketing-section-cta'
        data-marketing-variant='included-single'
        data-marketing-owner='apps/web/app/(marketing)/smart-links/SmartLinksLanding.tsx'
      >
        <MarketingContainer width='page'>
          <h2
            id='smart-links-cta'
            className='text-balance line-clamp-2 text-3xl font-semibold tracking-tight sm:text-4xl'
          >
            {hero.ctaTitle}
          </h2>
          <p className='mt-4 max-w-xl text-base leading-7 text-secondary-token'>
            {hero.ctaBody}
          </p>
          <div className='mt-8'>
            <Button asChild variant='secondary' size='marketing-page'>
              <Link
                href={createSmartLink.href}
                prefetch={resolveMarketingAuthPrefetch(createSmartLink.href)}
              >
                {createSmartLink.label}
              </Link>
            </Button>
          </div>
        </MarketingContainer>
      </section>
    </MarketingPageShell>
  );
}
