import { Button } from '@jovie/ui';
import Link from 'next/link';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { resolveMarketingAuthPrefetch } from '@/data/marketing/authEntryPrefetch';
import { MobileWebScreen } from './device/DeviceScreen';
import { MarketingCenteredStageHero } from './MarketingCenteredStageHero';
import { MarketingHero } from './MarketingHero';
import './MarketingFeatureHero.css';

/**
 * What the page showcases decides the layout (JOV-17951, Tim 2026-12-23):
 * - phone: a phone-sized product, such as a smart link, beside the copy.
 * - panel: a compact product panel, such as a field or a list, beside it.
 * - wide: a full app screen, under centred copy.
 */
export type MarketingFeatureHeroKind = 'phone' | 'panel' | 'wide';

/**
 * Both side kinds are the F-layout hero with the live product as its aha
 * capture (data/marketing/sections.ts, heroDecision.ts); data-hero-kind
 * says which product shape it holds.
 */
const SIDE_HERO_VARIANT = 'split-screenshot-right';

interface HeroLink {
  readonly href: string;
  readonly label: string;
  readonly prefetch?: boolean;
}

export interface MarketingFeatureHeroProps {
  readonly kind: MarketingFeatureHeroKind;
  readonly headingId: string;
  /** Repo path of the page component, for the section owner contract. */
  readonly owner: string;
  readonly title: string;
  /** One sentence under the headline. */
  readonly support: string;
  /** A link, or a ready-made primary button such as a tracked download. */
  readonly primaryCta: HeroLink | ReactElement;
  /** The one quiet link beside the primary button. */
  readonly quietLink?: HeroLink;
  /** Test id on the product frame. */
  readonly mediaTestId: string;
  /** Any real product component or picture. */
  readonly children: ReactNode;
  /** Quiet content after the hero, such as the rest of the page copy. */
  readonly footer?: ReactNode;
}

function HeroMedia({
  kind,
  mediaTestId,
  children,
}: Readonly<{
  kind: Exclude<MarketingFeatureHeroKind, 'wide'>;
  mediaTestId: string;
  children: ReactNode;
}>) {
  return (
    <div className='marketing-feature-hero__media' data-hero-kind={kind}>
      <div aria-hidden='true' className='marketing-feature-hero__light' />
      {kind === 'phone' ? (
        <div className='marketing-feature-hero__phone'>
          <MobileWebScreen testId={mediaTestId}>{children}</MobileWebScreen>
        </div>
      ) : (
        <div
          data-testid={mediaTestId}
          className='marketing-feature-hero__panel marketing-rounded-frame border border-subtle bg-surface-0'
        >
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * The one shared feature-page hero, in three kinds. Phone and panel set the
 * copy on the left of the first screen and the real product, large, on the
 * right; wide centres the copy over a full-width stage. Only the kind and the
 * product differ between pages.
 */
export function MarketingFeatureHero({
  kind,
  headingId,
  owner,
  title,
  support,
  primaryCta,
  quietLink,
  mediaTestId,
  children,
  footer,
}: Readonly<MarketingFeatureHeroProps>) {
  if (kind === 'wide') {
    return (
      <MarketingCenteredStageHero
        headingId={headingId}
        owner={owner}
        title={title}
        support={support}
        primaryCta={primaryCta}
        quietLink={quietLink}
        stageTestId={mediaTestId}
        footer={footer}
      >
        {children}
      </MarketingCenteredStageHero>
    );
  }

  return (
    <div
      data-accent='ion'
      data-hero-kind={kind}
      className='marketing-feature-hero marketing-hero-dock relative overflow-hidden'
    >
      <MarketingHero
        variant='unstyled'
        className='marketing-feature-hero__section public-container'
        headingId={headingId}
        testId='marketing-section-hero'
        sectionVariant={SIDE_HERO_VARIANT}
        sectionOwner={owner}
      >
        <div className='marketing-feature-hero__copy'>
          <h1
            id={headingId}
            data-wrap='editorial-title'
            className='marketing-h1-max-two-lines marketing-type-display text-balance text-primary-token'
          >
            {title}
          </h1>
          <p className='marketing-type-lede mt-5 text-pretty text-secondary-token'>
            {support}
          </p>
          <div className='mt-8 flex flex-wrap items-center gap-x-6 gap-y-3'>
            {isValidElement(primaryCta) ? (
              primaryCta
            ) : (
              <Button asChild variant='primary' size='md'>
                <Link
                  href={primaryCta.href}
                  prefetch={resolveMarketingAuthPrefetch(
                    primaryCta.href,
                    primaryCta.prefetch
                  )}
                  data-primary-action='true'
                >
                  {primaryCta.label}
                </Link>
              </Button>
            )}
            {quietLink ? (
              <Link
                href={quietLink.href}
                prefetch={quietLink.prefetch}
                className='focus-ring-themed rounded-full text-sm text-secondary-token underline-offset-4 hover:text-primary-token hover:underline'
              >
                {quietLink.label}
              </Link>
            ) : null}
          </div>
        </div>
        <HeroMedia kind={kind} mediaTestId={mediaTestId}>
          {children}
        </HeroMedia>
      </MarketingHero>
      {footer}
    </div>
  );
}
