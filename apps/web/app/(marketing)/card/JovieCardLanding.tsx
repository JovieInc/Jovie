import { Button } from '@jovie/ui';
import {
  JOVIE_ICON_PATH,
  JOVIE_ICON_VIEW_BOX,
} from '@/components/atoms/jovie-icon-path';
import { RealCapture } from '@/components/homepage/v3/RealCapture';
import { ArtistStoryLights } from '@/components/marketing/ArtistStoryClaim';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import {
  MarketingFeatureWide,
  MarketingPhoneFrame,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { QRCode } from '@/components/molecules/QRCode';
import { BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import {
  JOVIE_CARD_HERO_EVIDENCE as evidence,
  JOVIE_CARD_COPY,
} from '@/data/jovieCardCopy';
import { CARD_STORY as story } from '@/data/marketing/artistStories';
import { JovieCardInterestCaptureWithAuth } from './JovieCardInterestCapture';
import '@/components/marketing/ArtistStory.css';

export function JovieCardLanding() {
  return (
    <div className='feature-story story-wallet'>
      <div className='story-hero'>
        <ArtistStoryLights picture='card-open' />
        <section
          data-testid='marketing-section-hero'
          data-marketing-owner={evidence.componentPath}
          data-marketing-variant='centered-none'
        >
          <div
            data-testid={evidence.testId}
            data-product-evidence-kind={evidence.kind}
            data-product-evidence-capability={evidence.capabilityId}
          >
            <MarketingWords
              hero
              headingId='card-title'
              title={
                <>
                  {story.title[0]} <br />
                  {story.title[1]}
                </>
              }
              support={story.availability}
            />
          </div>
          <div className='story-action'>
            <Button asChild size='marketing'>
              <a href='#join-the-list'>
                {JOVIE_CARD_COPY.publication.primaryCta}
              </a>
            </Button>
          </div>
        </section>
        <figure className='story-pass'>
          <ImageryStage
            fill
            sizes='368px'
            src='/img/artist-story/wallet-sky.webp'
            unoptimized
            alt=''
          />
          <svg
            aria-hidden='true'
            width='24'
            height='24'
            viewBox={JOVIE_ICON_VIEW_BOX}
          >
            <path fill='currentColor' d={JOVIE_ICON_PATH} />
          </svg>
          <figcaption>
            <strong>{story.artist}</strong>
            <small>{story.address}</small>
          </figcaption>
          <div className='story-code'>
            <QRCode
              data={new URL(`${APP_ROUTES.CARD}#how-it-works`, BASE_URL).href}
              label={story.scan}
              size={148}
            />
          </div>
          <small>{story.scan}</small>
        </figure>
      </div>
      <div id='how-it-works'>
        <MarketingFeatureWide
          owner={evidence.componentPath}
          headingId='card-scan'
          {...story.profile}
        >
          <MarketingPhoneFrame>
            <RealCapture capture='profile' />
            <ImageryStage
              className='story-release-cover'
              width={148}
              height={148}
              src='/img/demo-artists/ivo-lindqvist/covers/blue/night-ferry.webp'
              alt=''
              unoptimized
            />
          </MarketingPhoneFrame>
        </MarketingFeatureWide>
      </div>
      <section
        className='story-end'
        id='join-the-list'
        data-testid='marketing-section-cta'
        data-marketing-owner={evidence.componentPath}
        data-marketing-variant='final-single-claim'
      >
        <ArtistStoryLights picture='card-close' />
        <MarketingWords headingId='card-close' {...story.close} />
        <div>
          <JovieCardInterestCaptureWithAuth />
        </div>
      </section>
    </div>
  );
}
