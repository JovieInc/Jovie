import { Button } from '@jovie/ui';
import Link from 'next/link';
import { MarketingPageShell } from '@/components/marketing';
import { MarketingDisplayHeading } from '@/components/marketing/MarketingDisplayHeading';
import {
  MarketingGridBand,
  MarketingGridCell,
  MarketingOpticalGrid,
} from '@/components/marketing/MarketingOpticalGrid';
import { resolveMarketingAuthPrefetch } from '@/data/marketing/authEntryPrefetch';
import { getSmartLinkCreateIntent } from '@/data/marketingCtaIntents';
import { getSmartLinksHeroCopy } from '@/data/smartLinksHeroCopy';
import { isCodeFlagEnabled } from '@/lib/flags/code-flags';
import { SmartLinksDemo } from './SmartLinksDemo';

const STEP_BODIES = [
  'Artwork and artist come first. Every available music app lives in one dial.',
  'Pick a service once. Stream Now follows that choice.',
  'Your choice follows the next release. You can always switch.',
] as const;
const STEP_COLUMNS = [
  [1, 5],
  [5, 9],
  [9, 13],
] as const;

export function SmartLinksLanding() {
  const hero = getSmartLinksHeroCopy(
    isCodeFlagEnabled('MARKETING_GENERIC_CREATOR_NAV')
  );
  const createSmartLink = getSmartLinkCreateIntent();

  return (
    <MarketingPageShell className='bg-base text-primary-token'>
      <MarketingOpticalGrid overlay='audit'>
        {/* Static matte hero: no photo or animated field behind the copy (Tim,
          2026-10-29). One focal point: headline, one line, one primary CTA. */}
        <MarketingGridBand
          as='section'
          aria-labelledby='smart-links-title'
          className='marketing-hero-dock marketing-hero-dock--inset relative py-14 sm:py-24'
          data-testid='marketing-section-hero'
          data-marketing-variant='split-screenshot-right'
          data-marketing-owner='apps/web/app/(marketing)/smart-links/SmartLinksLanding.tsx'
        >
          <MarketingGridCell
            id='hero'
            desktop={[1, 7]}
            className='grid content-center'
          >
            <MarketingDisplayHeading
              as='h1'
              id='smart-links-title'
              size='standard'
            >
              {hero.title}
            </MarketingDisplayHeading>
            <p className='mt-6 max-w-xl text-base leading-7 text-secondary-token sm:text-lg'>
              {hero.intro}
            </p>
            <div className='mt-8 flex flex-wrap items-center gap-x-6 gap-y-3'>
              <Button asChild variant='primary' size='md'>
                <Link
                  href={createSmartLink.href}
                  prefetch={resolveMarketingAuthPrefetch(createSmartLink.href)}
                >
                  {createSmartLink.label}
                </Link>
              </Button>
              <Link
                href='/tim/never-say-a-word?noredirect=1'
                prefetch={false}
                className='focus-ring-themed rounded-full text-sm text-secondary-token underline-offset-4 hover:text-primary-token hover:underline'
              >
                Open the live example
              </Link>
            </div>
          </MarketingGridCell>
          <MarketingGridCell
            id='demo'
            desktop={[7, 13]}
            className='grid items-center'
          >
            <SmartLinksDemo />
          </MarketingGridCell>
        </MarketingGridBand>

        <MarketingGridBand
          as='section'
          id='how-it-works'
          aria-labelledby='smart-links-how'
          className='marketing-optical-grid__divider py-12 sm:py-16'
          data-testid='marketing-section-how-it-works'
          data-marketing-variant='3-step-strip'
          data-marketing-owner='apps/web/app/(marketing)/smart-links/SmartLinksLanding.tsx'
        >
          <MarketingGridCell id='how'>
            <MarketingDisplayHeading as='h2' id='smart-links-how'>
              {hero.howTitle}
            </MarketingDisplayHeading>
          </MarketingGridCell>
          {hero.stepTitles.map((title, index) => (
            <MarketingGridCell
              key={title}
              id={`s${index + 1}`}
              desktop={STEP_COLUMNS[index]}
            >
              <article className='marketing-optical-grid__divider pt-5'>
                <h3 className='text-balance text-lg font-semibold'>{title}</h3>
                <p className='mt-3 text-sm leading-6 text-secondary-token'>
                  {STEP_BODIES[index]}
                </p>
              </article>
            </MarketingGridCell>
          ))}
        </MarketingGridBand>

        <MarketingGridBand
          as='section'
          aria-labelledby='smart-links-cta'
          className='py-12 sm:py-16'
          data-testid='marketing-section-cta'
          data-marketing-variant='included-single'
          data-marketing-owner='apps/web/app/(marketing)/smart-links/SmartLinksLanding.tsx'
        >
          <MarketingGridCell id='cta' desktop={[1, 10]}>
            <MarketingDisplayHeading as='h2' id='smart-links-cta'>
              {hero.ctaTitle}
            </MarketingDisplayHeading>
            <p className='mt-4 max-w-xl text-base leading-7 text-secondary-token'>
              {hero.ctaBody}
            </p>
            <div className='mt-8'>
              <Button asChild variant='secondary' size='md'>
                <Link
                  href={createSmartLink.href}
                  prefetch={resolveMarketingAuthPrefetch(createSmartLink.href)}
                >
                  {createSmartLink.label}
                </Link>
              </Button>
            </div>
          </MarketingGridCell>
        </MarketingGridBand>
      </MarketingOpticalGrid>
    </MarketingPageShell>
  );
}
