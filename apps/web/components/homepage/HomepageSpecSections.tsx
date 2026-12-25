import type { ReactNode } from 'react';
import { WaitlistRoleForm } from '@/components/features/waitlist/WaitlistRoleForm';
import {
  HomepageClaimForm,
  HomepageStoryHero,
} from '@/components/homepage/HomepageEditorial';
import { StageMotion } from '@/components/homepage/v3/StageMotion';
import { MarketingFeatureHeroBackdrop } from '@/components/marketing/MarketingFeatureHeroBackdrop';
import {
  MarketingFeatureBeside,
  MarketingFeatureWide,
} from '@/components/marketing/MarketingFeatureSections';
import {
  HOMEPAGE_EDITORIAL_COPY,
  HOMEPAGE_INVITE_ANCHOR,
} from '@/data/homepageEditorialCopy';
import { isHomepageStartCtaEnabled } from '@/data/homepageStartCta';
import type {
  MarketingPageSection,
  MarketingPageSections,
} from '@/lib/content-records/marketing-page';
import { RealCapture } from './v3/RealCapture';

const OWNER = 'apps/web/components/homepage/HomepageSpecSections.tsx';
const COPY = HOMEPAGE_EDITORIAL_COPY;

function Features() {
  return (
    <div className='home-features'>
      <MarketingFeatureBeside
        section='feature-split'
        owner={OWNER}
        headingId='home-releases'
        title={COPY.releases.headline}
        support={COPY.releases.body}
      >
        <div className='home-phone home-release'>
          <div className='home-phone__screen'>
            <RealCapture capture='releasePage' sizes='360px' />
          </div>
        </div>
      </MarketingFeatureBeside>
      <MarketingFeatureBeside
        section='feature-split'
        flip
        owner={OWNER}
        headingId='home-profile'
        title={COPY.profile.headline}
        support={COPY.profile.body}
      >
        <div className='home-phone home-profile'>
          <div className='home-phone__screen'>
            <RealCapture capture='profileRelease' sizes='360px' />
          </div>
        </div>
      </MarketingFeatureBeside>
      <MarketingFeatureWide
        section='product-gallery'
        owner={OWNER}
        headingId='home-audience'
        title={COPY.audience.headline}
        support={COPY.audience.body}
      >
        <div className='home-chart'>
          <RealCapture
            capture='audienceDesktop'
            sizes='(max-width: 1440px) 100vw, 1248px'
          />
          <div className='home-chart__mobile'>
            <RealCapture capture='audienceMobile' sizes='350px' />
          </div>
        </div>
      </MarketingFeatureWide>
    </div>
  );
}

function Claim() {
  const open = isHomepageStartCtaEnabled();
  const copy = open ? COPY.claim : COPY.invite;
  return (
    <section
      className='hv3 home-claim marketing-feature-layout'
      id={HOMEPAGE_INVITE_ANCHOR}
      aria-labelledby='home-claim-title'
      data-marketing-owner={OWNER}
      data-testid='marketing-section-cta'
      data-marketing-variant='final-single-claim'
      data-accent='ion'
      data-pen-section='invite'
    >
      <MarketingFeatureHeroBackdrop picture='night-ferry' />
      <div className='home-claim__content'>
        <h2
          id='home-claim-title'
          className='marketing-feature-section-title text-balance'
        >
          {copy.headline}
        </h2>
        <p className='marketing-feature-lede text-secondary-token'>
          {copy.subhead}
        </p>
        {open ? (
          <HomepageClaimForm />
        ) : (
          <div className='hv3-form'>
            <WaitlistRoleForm
              presentation='chips'
              align='center'
              headingLevel={2}
              title={COPY.invite.headline}
              roleLabel={COPY.invite.roleLabel}
              submitLabel={COPY.invite.action}
            />
          </div>
        )}
      </div>
    </section>
  );
}

function renderHero(entry: MarketingPageSection, headingId: string): ReactNode {
  if (entry.section !== 'hero') return null;
  return (
    <HomepageStoryHero
      key='hero'
      headingId={headingId}
      copy={{ ...HOMEPAGE_EDITORIAL_COPY.hero, ...entry.copy }}
    />
  );
}

export function HomepageSpecSections({
  sections,
  headingId = 'home-hero-heading',
}: Readonly<{
  sections: MarketingPageSections;
  headingId?: string;
}>) {
  return (
    <>
      {sections.map(entry => renderHero(entry, headingId))}
      <Features />
      <Claim />
      <StageMotion paletteQuery='releases' paletteTarget='Releases' />
    </>
  );
}
