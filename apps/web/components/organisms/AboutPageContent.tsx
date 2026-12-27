import { Button } from '@jovie/ui';

import { RealCapture } from '@/components/homepage/v3/RealCapture';
import {
  ArtistStoryClaim,
  ArtistStoryLights,
} from '@/components/marketing/ArtistStoryClaim';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import {
  MarketingFeatureWide,
  MarketingPhoneFrame,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';

import { ABOUT_COPY, ABOUT_FACTS, ABOUT_FAQ_ITEMS } from '@/data/aboutCopy';
import { ABOUT_STORY as story } from '@/data/marketing/artistStories';
import '@/components/marketing/ArtistStory.css';

export { ABOUT_FAQ_ITEMS };

const owner = 'apps/web/components/organisms/AboutPageContent.tsx';

export function AboutPageContent() {
  return (
    <div className='feature-story story-about'>
      <section
        className='story-hero story-sky marketing-hero-dock'
        data-testid='marketing-section-hero'
        data-marketing-owner={owner}
        data-marketing-variant='centered-none'
      >
        <ImageryStage
          fill
          unoptimized
          priority
          sizes='100vw'
          alt=''
          src='/img/artist-story/building-blue.webp'
        />
        <MarketingWords
          hero
          headingId='about-heading'
          title={ABOUT_COPY.headline}
          support={story.opening}
        />
      </section>
      <MarketingFeatureWide
        headingId='about-profile'
        owner={owner}
        {...story.profile}
      >
        <MarketingPhoneFrame>
          <RealCapture capture='profile' />
        </MarketingPhoneFrame>
      </MarketingFeatureWide>
      <div className='story-horizon'>
        <MarketingWords headingId='about-ownership' {...story.ownership} />
      </div>
      <div className='story-city'>
        <ArtistStoryLights picture='about-made-in-la' />
        <MarketingWords
          headingId='about-location'
          title={story.location}
          support={`Founded by ${ABOUT_FACTS.founder}.`}
        />
      </div>
      <div>
        <MarketingWords
          headingId='about-contact'
          title={story.contact}
          support={ABOUT_COPY.contact.email}
        />
        <div className='story-action'>
          <Button asChild size='marketing'>
            <a href={`mailto:${ABOUT_COPY.contact.email}`}>{story.email}</a>
          </Button>
        </div>
      </div>
      <section
        className='story-details'
        data-testid='marketing-section-faq'
        data-marketing-owner={owner}
        data-marketing-variant='objection-handler'
      >
        <h2 className='text-balance'>{ABOUT_COPY.questionsLabel}</h2>
        <dl>
          {ABOUT_FAQ_ITEMS.map(item => (
            <div key={item.question}>
              <dt>{item.question}</dt>
              <dd>{item.answer}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section
        className='story-end'
        data-testid='marketing-section-cta'
        data-marketing-owner={owner}
        data-marketing-variant='final-single-claim'
      >
        <ArtistStoryLights picture='about-close' />
        <MarketingWords headingId='about-close' {...story.close} />
        <ArtistStoryClaim />
      </section>
    </div>
  );
}
