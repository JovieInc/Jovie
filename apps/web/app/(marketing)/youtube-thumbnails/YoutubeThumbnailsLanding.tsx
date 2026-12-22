import { Button } from '@jovie/ui';
import Link from 'next/link';
import {
  MarketingContainer,
  MarketingFeatureGrid,
  MarketingHero,
  MarketingPageShell,
} from '@/components/marketing';
import { MarketingStepStrip } from '@/components/marketing/MarketingStepStrip';
import { MarketingTextSectionHeading } from '@/components/marketing/MarketingTextSectionHeading';
import { MarketingCtaSection } from '@/components/site/MarketingCtaSection';
import { APP_ROUTES, PUBLIC_ENTRY_HREF } from '@/constants/routes';
import { YOUTUBE_THUMBNAILS_COPY as copy } from '@/data/youtubeThumbnailsCopy';
import { YoutubeThumbnailPasteForm } from './YoutubeThumbnailPasteForm';

/** Apply needs an account and YouTube Connect; /start makes the account. */
export const YOUTUBE_THUMBNAILS_APPLY_HREF = `${PUBLIC_ENTRY_HREF}?source=youtube-thumbnails&intent=apply`;
export const YOUTUBE_THUMBNAILS_GET_STARTED_HREF = `${APP_ROUTES.START}?source=youtube-thumbnails`;

export function YoutubeThumbnailsLanding() {
  return (
    <MarketingPageShell className='bg-base text-primary-token'>
      <div>
        <div className='marketing-hero-dock marketing-hero-dock--inset relative overflow-hidden'>
          <MarketingHero
            variant='left'
            sectionVariant='left-none'
            headingId='youtube-thumbnails-hero-heading'
            testId='marketing-section-hero'
          >
            <p className='homepage-section-eyebrow'>{copy.hero.eyebrow}</p>
            <h1
              id='youtube-thumbnails-hero-heading'
              data-testid='youtube-thumbnails-hero-heading'
              className='marketing-h1-linear youtube-thumbnails-hero-title mt-5 max-w-3xl text-primary-token line-clamp-2'
            >
              {copy.hero.title}
            </h1>
            <p className='mt-5 max-w-2xl text-base leading-7 text-secondary-token sm:text-lg'>
              {copy.hero.body}
            </p>
            <YoutubeThumbnailPasteForm
              className='mt-8 w-full'
              applyHref={YOUTUBE_THUMBNAILS_APPLY_HREF}
            />
          </MarketingHero>
        </div>

        <section
          id='how-it-works'
          aria-labelledby='approval-loop-heading'
          className='border-t border-subtle py-16 sm:py-20'
          data-testid='marketing-section-how-it-works'
          data-marketing-owner='apps/web/app/(marketing)/youtube-thumbnails/YoutubeThumbnailsLanding.tsx'
          data-marketing-variant='3-step-strip'
        >
          <MarketingContainer width='page'>
            <MarketingTextSectionHeading
              align='center'
              body={copy.workflow.body}
              eyebrow={copy.workflow.eyebrow}
              title={copy.workflow.title}
              titleId='approval-loop-heading'
            />
            <MarketingStepStrip
              stepLabel={index => <>0{index + 1}</>}
              stepTitleClassName='mt-3 text-lg font-medium'
              steps={copy.workflow.steps}
            />
          </MarketingContainer>
        </section>

        <section
          aria-labelledby='thumbnail-safeguards-heading'
          className='bg-panel py-16 sm:py-20'
          data-testid='marketing-section-feature-grid'
          data-marketing-owner='apps/web/app/(marketing)/youtube-thumbnails/YoutubeThumbnailsLanding.tsx'
          data-marketing-variant='two-column-text'
        >
          <MarketingContainer width='page'>
            <MarketingTextSectionHeading
              eyebrow={copy.safeguards.eyebrow}
              title={copy.safeguards.title}
              titleId='thumbnail-safeguards-heading'
            >
              <MarketingFeatureGrid items={copy.safeguards.items} />
            </MarketingTextSectionHeading>
          </MarketingContainer>
        </section>

        <MarketingCtaSection
          aria-labelledby='youtube-thumbnails-included-heading'
          className='py-16 sm:py-20'
          data-testid='marketing-section-cta'
          data-marketing-variant='included-single'
          data-marketing-owner='apps/web/app/(marketing)/youtube-thumbnails/YoutubeThumbnailsLanding.tsx'
        >
          <MarketingContainer width='page'>
            <MarketingTextSectionHeading
              align='center'
              body={copy.included.body}
              eyebrow={copy.included.eyebrow}
              title={copy.included.title}
              titleId='youtube-thumbnails-included-heading'
            >
              <div className='mt-8 flex justify-center'>
                <Button asChild variant='primary' size='md'>
                  <Link
                    href={YOUTUBE_THUMBNAILS_GET_STARTED_HREF}
                    data-testid='youtube-thumbnails-get-started-cta'
                  >
                    {copy.included.cta}
                  </Link>
                </Button>
              </div>
            </MarketingTextSectionHeading>
          </MarketingContainer>
        </MarketingCtaSection>
      </div>
    </MarketingPageShell>
  );
}
