import { Button } from '@jovie/ui';
import { RealCapture } from '@/components/homepage/v3/RealCapture';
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
          <figcaption>{story.preview}</figcaption>
          <strong>{story.artist}</strong>
          <QRCode
            data={new URL(`${APP_ROUTES.CARD}#how-it-works`, BASE_URL).href}
            label={story.scan}
            size={172}
          />
          <small>{story.scan}</small>
        </figure>
      </div>
      <div id='how-it-works'>
        <MarketingFeatureWide
          owner={evidence.componentPath}
          section='capture'
          headingId='card-scan'
          {...story.profile}
        >
          <MarketingPhoneFrame>
            <RealCapture capture='profile' />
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
        <MarketingWords headingId='card-close' {...story.close} />
        <div>
          <JovieCardInterestCaptureWithAuth />
        </div>
      </section>
    </div>
  );
}
