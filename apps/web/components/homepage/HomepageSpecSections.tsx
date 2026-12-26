import { Check } from 'lucide-react';
import Link from 'next/link';
import {
  MarketingArtistClose,
  MarketingFeatureWide,
  MarketingPhoneFrame,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { APP_ROUTES } from '@/constants/routes';
import { HOMEPAGE_EDITORIAL_COPY as COPY } from '@/data/homepageEditorialCopy';
import {
  isHomepageStartCtaEnabled,
  resolveHomepageHeroPrimaryAction,
} from '@/data/homepageStartCta';
import {
  ARTIST_VISIBILITY_OFFER,
  formatUsdAmount,
  HOMEPAGE_OFFER,
} from '@/lib/billing/offer-truth';
import type { MarketingPageSections } from '@/lib/content-records/marketing-page';
import { HomepageInviteClose } from './HomepageEditorial';
import { RealCapture } from './v3/RealCapture';
import './HomepageStory.css';

const owner = 'apps/web/components/homepage/HomepageSpecSections.tsx';

function Audience() {
  return (
    <MarketingFeatureWide
      headingId='home-audience'
      owner={owner}
      title='Keep the people who listen.'
      support='They leave an email, and you see your audience grow.'
    >
      <div className='public-container home-audience'>
        <MarketingPhoneFrame className='home-signup'>
          <RealCapture capture='signup' />
        </MarketingPhoneFrame>
        <div className='home-chart'>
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

const benefits = [
  [
    'A countdown page before each release',
    'People join your list while they wait',
  ],
  ['The first week of every release', COPY.musicApps],
  ['Your list, to keep', 'Download every email'],
] as const;

function Offer() {
  const { displayName, monthlyUsd, interval } = ARTIST_VISIBILITY_OFFER.pro;
  const name = displayName.replace(/^Jovie /, '');
  return (
    <section
      data-testid='marketing-section-pricing'
      data-marketing-owner={owner}
      className='home-offer'
      aria-labelledby='home-price'
      data-accent='ion'
    >
      <MarketingWords
        headingId='home-price'
        title={
          <>
            Your page is free. <br />
            {name} is {formatUsdAmount(monthlyUsd)} a {interval}.
          </>
        }
        support={HOMEPAGE_OFFER.support}
      />
      <div className='home-plan'>
        <strong>{displayName}</strong>
        <p>Everything on your free page, plus</p>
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
    ...COPY.hero,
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
        title={COPY.hero.headline}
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
        {primary.showInviteNote ? COPY.hero.note : HOMEPAGE_OFFER.note}
        <Link
          prefetch={false}
          href='/tim'
          data-testid='homepage-hero-live-profile'
        >
          {entry.copy.secondaryAction}
        </Link>
      </div>
      <MarketingPhoneFrame className='home-profile'>
        <RealCapture capture='profile' priority />
      </MarketingPhoneFrame>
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
      <div className='public-container home-library'>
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
      <div className='home-links'>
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
