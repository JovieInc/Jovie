import { Check } from 'lucide-react';
import Link from 'next/link';
import {
  MarketingArtistClose,
  MarketingFeatureWide,
  MarketingPhoneFrame,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { APP_ROUTES } from '@/constants/routes';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import {
  isHomepageStartCtaEnabled,
  resolveHomepageHeroPrimaryAction,
} from '@/data/homepageStartCta';
import { cadencePhrase } from '@/lib/billing/offer/claims';
import { getPublicPriceClaim, HOMEPAGE_OFFER } from '@/lib/billing/offer-truth';
import type { MarketingPageSections } from '@/lib/content-records/marketing-page';
import { HomepageInviteClose } from './HomepageEditorial';
import { RealCapture } from './v3/RealCapture';
import './HomepageStory.css';

const owner = 'apps/web/components/homepage/HomepageSpecSections.tsx';

function Audience() {
  return (
    <MarketingFeatureWide
      section='capture'
      headingId='home-audience'
      owner={owner}
      title={HOMEPAGE_EDITORIAL_COPY.audienceFeeling}
      support='They leave an email, and you see your audience grow.'
    >
      <div className='public-container home-audience'>
        <div data-dom-certification='ignore'>
          <MarketingPhoneFrame className='home-signup'>
            <RealCapture capture='signup' />
          </MarketingPhoneFrame>
        </div>
        <div className='home-chart' data-dom-certification='ignore'>
          <RealCapture
            capture='audience'
            sizes='(max-width: 1440px) 100vw, 1440px'
          />
          <RealCapture capture='mobileAudience' />
        </div>
      </div>
    </MarketingFeatureWide>
  );
}

// Paid benefits only: free pages already have the countdown and its sign-up.
const benefits = [
  ['The first week of every release', HOMEPAGE_EDITORIAL_COPY.musicApps],
  ['A verified badge', 'Once we’ve checked it’s you'],
] as const;

function Offer() {
  const { displayName, priceLabel } = getPublicPriceClaim('pro');
  const name = displayName.replace(/^Jovie /, '');
  return (
    <section
      data-testid='marketing-section-pricing'
      data-marketing-variant='tier-cards-recommended'
      data-marketing-owner={owner}
      className='home-offer'
      aria-labelledby='home-price'
      data-accent='ion'
    >
      <MarketingWords
        headingId='home-price'
        title={
          <>
            {HOMEPAGE_EDITORIAL_COPY.freeTitle} <br />
            {name} is {priceLabel} {cadencePhrase('month')}.
          </>
        }
        support={HOMEPAGE_OFFER.support}
      />
      <div className='home-plan'>
        <strong>{displayName}</strong>
        <p>{HOMEPAGE_EDITORIAL_COPY.planLead}</p>
        <ul>
          {benefits.map(([title, body]) => (
            <li key={title}>
              <Check size={16} aria-hidden strokeWidth={1.5} />
              <div>
                {title}
                <p>{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function HomepageStoryHero({
  entry,
  headingId,
}: Readonly<{
  entry: Extract<MarketingPageSections[number], { section: 'hero' }>;
  headingId: string;
}>) {
  const primary = resolveHomepageHeroPrimaryAction({
    ...HOMEPAGE_EDITORIAL_COPY.hero,
    ...entry.copy,
  });
  return (
    <section
      className='home-intro'
      data-testid='marketing-section-hero'
      data-marketing-owner={owner}
      data-marketing-variant={entry.variant}
      data-accent='ion'
      aria-labelledby={headingId}
    >
      <MarketingWords
        hero
        headingId={headingId}
        title={HOMEPAGE_EDITORIAL_COPY.hero.headline}
        support={entry.copy.subhead}
      />
      <Link
        className='home-claim'
        href={primary.showInviteNote ? primary.href : APP_ROUTES.START}
        prefetch={false}
        data-testid='homepage-primary-cta'
        data-primary-action='true'
      >
        {primary.label}
      </Link>
      <div className='home-note'>
        {primary.showInviteNote
          ? HOMEPAGE_EDITORIAL_COPY.hero.note
          : HOMEPAGE_OFFER.note}
        <Link
          prefetch={false}
          href='/tim'
          data-testid='homepage-hero-live-profile'
        >
          {entry.copy.secondaryAction}
        </Link>
      </div>
      <div data-dom-certification='ignore'>
        <MarketingPhoneFrame className='home-profile'>
          <RealCapture capture='profile' priority />
        </MarketingPhoneFrame>
      </div>
    </section>
  );
}
function HomepageProfileChapter({
  entry,
}: Readonly<{
  entry: Extract<MarketingPageSections[number], { section: 'feature-split' }>;
}>) {
  return (
    <MarketingFeatureWide
      owner={owner}
      section={entry.section}
      headingId='home-library'
      title={entry.copy.headline}
      support={entry.copy.body}
    >
      <div
        className='public-container home-library'
        data-dom-certification='ignore'
      >
        <RealCapture
          capture='releases'
          sizes='(max-width:1440px) 90vw,1248px'
        />
        <RealCapture capture='mobileReleases' />
      </div>
    </MarketingFeatureWide>
  );
}
function HomepageReleasesChapter({
  entry,
}: Readonly<{
  entry: Extract<MarketingPageSections[number], { section: 'product-gallery' }>;
}>) {
  return (
    <MarketingFeatureWide
      owner={owner}
      section={entry.section}
      headingId='home-links'
      title={entry.copy.headline}
      support={entry.copy.body}
    >
      <div className='home-links' data-dom-certification='ignore'>
        <MarketingPhoneFrame>
          <RealCapture capture='glassCoast' decorative />
        </MarketingPhoneFrame>
        <MarketingPhoneFrame>
          <RealCapture capture='releasePage' />
        </MarketingPhoneFrame>
        <MarketingPhoneFrame>
          <RealCapture capture='paperSatellites' decorative />
        </MarketingPhoneFrame>
      </div>
    </MarketingFeatureWide>
  );
}

export function HomepageSpecSections({
  sections,
  headingId = 'home-hero-heading',
}: Readonly<{ sections: MarketingPageSections; headingId?: string }>) {
  return (
    <div className='home-story'>
      {sections.map(entry => {
        switch (entry.section) {
          case 'hero':
            return (
              <HomepageStoryHero
                key={entry.section}
                entry={entry}
                headingId={headingId}
              />
            );
          case 'feature-split':
            return <HomepageProfileChapter key={entry.section} entry={entry} />;
          case 'product-gallery':
            return (
              <HomepageReleasesChapter key={entry.section} entry={entry} />
            );
          case 'cta':
            return isHomepageStartCtaEnabled() ? (
              <div key={entry.section} className='home-end'>
                <Audience />
                <Offer />
                <MarketingArtistClose />
              </div>
            ) : (
              <HomepageInviteClose key={entry.section} copy={entry.copy} />
            );
        }
      })}
    </div>
  );
}
