'use client';

import Link from 'next/link';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import { MarketingFeatureHero } from '@/components/marketing/MarketingFeatureHero';
import {
  MarketingFeatureBeside,
  MarketingFeatureClosing,
  MarketingFeatureWide,
} from '@/components/marketing/MarketingFeatureSections';
import { MarketingPageShell } from '@/components/marketing/MarketingPageShell';
import { DSP_LINKS_COPY } from '@/data/dspLinksCopy';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import './DspLinksLanding.css';

const OWNER = 'apps/web/app/(marketing)/product/dsp-links/DspLinksLanding.tsx';

function DspLinksShot({
  shot,
  testId,
  priority = false,
}: Readonly<{
  shot: (typeof DSP_LINKS_COPY.shots)[keyof typeof DSP_LINKS_COPY.shots];
  testId?: string;
  priority?: boolean;
}>) {
  const frame = (
    <picture>
      <source
        media='(max-width: 47.99rem)'
        srcSet={shot.mobileSrc}
        type='image/webp'
      />
      <ImageryStage
        src={shot.src}
        alt={shot.alt}
        width={shot.width}
        height={shot.height}
        unoptimized
        priority={priority}
        className='dsp-links-shot'
      />
    </picture>
  );

  return testId ? <div data-testid={testId}>{frame}</div> : frame;
}

export function DspLinksLanding() {
  const claim = getClaimProfileIntent();

  return (
    <MarketingPageShell className='dsp-links-page bg-base text-primary-token'>
      <div className='marketing-feature-layout'>
        <MarketingFeatureHero
          kind='panel'
          headingId='dsp-links-title'
          owner={OWNER}
          title={DSP_LINKS_COPY.headline}
          support={DSP_LINKS_COPY.support}
          primaryCta={claim}
          quietLink={DSP_LINKS_COPY.quietLink}
          mediaTestId='dsp-links-panel'
          footer={
            <div className='public-container dsp-links-related'>
              <p className='dsp-links-related__list'>
                <Link
                  href={DSP_LINKS_COPY.links[0].href}
                  className='marketing-related-link focus-ring-themed'
                >
                  {DSP_LINKS_COPY.links[0].label}
                </Link>
                <Link
                  href={DSP_LINKS_COPY.links[1].href}
                  className='marketing-related-link focus-ring-themed'
                >
                  {DSP_LINKS_COPY.links[1].label}
                </Link>
                <Link
                  href={DSP_LINKS_COPY.links[2].href}
                  className='marketing-related-link focus-ring-themed'
                >
                  {DSP_LINKS_COPY.links[2].label}
                </Link>
              </p>
            </div>
          }
        >
          <DspLinksShot
            shot={DSP_LINKS_COPY.shots.found}
            testId='dsp-links'
            priority
          />
        </MarketingFeatureHero>
      </div>

      <MarketingFeatureBeside
        headingId='dsp-links-suggestion-title'
        owner={OWNER}
        title={DSP_LINKS_COPY.suggestion.title}
        support={DSP_LINKS_COPY.suggestion.support}
      >
        <DspLinksShot shot={DSP_LINKS_COPY.shots.suggestion} />
      </MarketingFeatureBeside>

      <MarketingFeatureBeside
        headingId='dsp-links-paste-title'
        owner={OWNER}
        title={DSP_LINKS_COPY.paste.title}
        support={DSP_LINKS_COPY.paste.support}
        flip
      >
        <DspLinksShot shot={DSP_LINKS_COPY.shots.paste} />
      </MarketingFeatureBeside>

      <MarketingFeatureWide
        headingId='dsp-links-listeners-title'
        owner={OWNER}
        title={DSP_LINKS_COPY.listeners.title}
        support={DSP_LINKS_COPY.listeners.support}
      >
        <DspLinksShot shot={DSP_LINKS_COPY.shots.listeners} />
      </MarketingFeatureWide>

      <MarketingFeatureWide
        headingId='dsp-links-country-title'
        owner={OWNER}
        title={DSP_LINKS_COPY.country.title}
        support={DSP_LINKS_COPY.country.support}
      >
        <DspLinksShot shot={DSP_LINKS_COPY.shots.country} />
      </MarketingFeatureWide>

      <MarketingFeatureClosing
        headingId='dsp-links-closing-title'
        owner={OWNER}
        title={DSP_LINKS_COPY.closing.title}
        primaryCta={claim}
        coverSrc='/img/demo-artists/ivo-lindqvist/backdrops/night-ferry.webp'
      />
    </MarketingPageShell>
  );
}
