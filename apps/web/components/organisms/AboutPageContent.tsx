import { Button } from '@jovie/ui';
import Link from 'next/link';
import { RealCapture } from '@/components/homepage/v3/RealCapture';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import {
  MarketingFeatureWide,
  MarketingPhoneFrame,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { APP_ROUTES } from '@/constants/routes';
import { ABOUT_COPY, ABOUT_FACTS, ABOUT_FAQ_ITEMS } from '@/data/aboutCopy';
import {
  CLAIM_PROFILE,
  ABOUT_STORY as story,
} from '@/data/marketing/artistStories';
import '@/components/marketing/ArtistStory.css';

export { ABOUT_FAQ_ITEMS };

const owner = 'apps/web/components/organisms/AboutPageContent.tsx';

export function AboutPageContent() {
  return (
    <div className='feature-story story-about'>
      <section
        className='story-hero story-sky'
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
          src='/img/demo-artists/ivo-lindqvist/white-building.webp'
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
        section='capture'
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
        data-testid='marketing-section-content-prose'
        data-marketing-owner={owner}
        data-marketing-variant='article-body'
      >
        {ABOUT_COPY.sections.map(({ id, label, text }) => (
          <div key={id}>
            <h2>{label}</h2>
            <p>{text}</p>
          </div>
        ))}
        <div>
          <h2>{ABOUT_COPY.contact.label}</h2>
          <p>
            <a href={`mailto:${ABOUT_COPY.contact.email}`}>
              {ABOUT_COPY.contact.email}
            </a>
          </p>
          <Link href={ABOUT_COPY.contact.supportPath}>
            {ABOUT_COPY.contact.supportLabel}
          </Link>
        </div>
        <div>
          <h2>{ABOUT_COPY.related.label}</h2>
          <ul className='mt-4 flex flex-wrap justify-center gap-5'>
            {ABOUT_COPY.related.links.map(link => (
              <li key={link.href}>
                <Link href={link.href}>{link.label}</Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section
        className='story-details'
        data-testid='marketing-section-faq'
        data-marketing-owner={owner}
        data-marketing-variant='objection-handler'
      >
        <h2>{ABOUT_COPY.questionsLabel}</h2>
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
        <ImageryStage
          fill
          unoptimized
          sizes='100vw'
          alt=''
          src='/img/demo-artists/ivo-lindqvist/backdrops/white-building.webp'
        />
        <MarketingWords headingId='about-close' {...story.close} />
        <div className='story-action'>
          <Button asChild size='marketing'>
            <Link href={APP_ROUTES.START}>{CLAIM_PROFILE}</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
