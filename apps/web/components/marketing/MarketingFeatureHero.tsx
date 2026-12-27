import type { ReactElement, ReactNode } from 'react';
import { MobileWebScreen } from './device/DeviceScreen';
import {
  MarketingCenteredStageHero,
  MarketingHeroCopy,
  type MarketingHeroLink,
} from './MarketingCenteredStageHero';
import { MarketingHero } from './MarketingHero';
import type { MarketingProductStageProps } from './MarketingProductStage';
import './MarketingFeatureHero.css';

/**
 * What the page showcases decides the layout (JOV-17951, Tim 2026-12-23):
 * - phone: a phone-sized product, such as a smart link, beside the copy.
 * - panel: a compact product panel, such as a field or a list, beside it.
 * - wide: a full app screen, under centred copy.
 * - route: words centred, then the link, the phone, and the places
 *   (JOV-17951). Live pages keep phone, panel, or wide.
 */
export type MarketingFeatureHeroKind = 'phone' | 'panel' | 'wide' | 'route';

/**
 * Both side kinds are the F-layout hero with the live product as its aha
 * capture (data/marketing/sections.ts, heroDecision.ts); data-hero-kind
 * says which product shape it holds.
 */
const SIDE_HERO_VARIANT = 'split-screenshot-right';

export interface MarketingFeatureHeroProps {
  readonly kind: MarketingFeatureHeroKind;
  readonly headingId: string;
  /** Repo path of the page component, for the section owner contract. */
  readonly owner: string;
  readonly title: string;
  /** One sentence under the headline. */
  readonly support: string;
  /** A link, or a ready-made primary button such as a tracked download. */
  readonly primaryCta: MarketingHeroLink | ReactElement;
  /** The one quiet link beside the primary button. */
  readonly quietLink?: MarketingHeroLink;
  /** One quiet line under the buttons, such as a plan or platform note. */
  readonly note?: string;
  /** Test id on the product frame. */
  readonly mediaTestId: string;
  /** Wide kind only: how the stage holds the product (default crop). */
  readonly stageFit?: MarketingProductStageProps['fit'];
  /** Any real product component or picture. */
  readonly children: ReactNode;
  /** Quiet content after the hero, such as the rest of the page copy. */
  readonly footer?: ReactNode;
  /**
   * Side kinds only: a <MarketingFeatureHeroBackdrop> in place of the soft
   * light. A slot, so pages without one never load its image code.
   */
  readonly backdrop?: ReactElement;
  /** Route kind only: the smart-link pill or address. */
  readonly routeLink?: ReactNode;
  /** Route kind only: where the link can send a listener. */
  readonly routePlaces?: ReactNode;
}

function HeroMedia({
  kind,
  mediaTestId,
  backdrop,
  children,
}: Readonly<{
  kind: Exclude<MarketingFeatureHeroKind, 'wide' | 'route'>;
  mediaTestId: string;
  backdrop?: ReactElement;
  children: ReactNode;
}>) {
  const background = backdrop ?? (
    <div aria-hidden='true' className='marketing-feature-hero__light' />
  );
  return (
    <div
      className='marketing-feature-hero__media'
      data-hero-media={mediaTestId}
    >
      {kind === 'phone' && background}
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
      {/* After the panel so its closing tag has arrived before the light
          paints and the temporary height reservation is released. */}
      {kind === 'panel' && background}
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
  note,
  mediaTestId,
  stageFit,
  children,
  footer,
  backdrop,
  routeLink,
  routePlaces,
}: Readonly<MarketingFeatureHeroProps>) {
  if (kind === 'wide' || kind === 'route') {
    return (
      <MarketingCenteredStageHero
        headingId={headingId}
        owner={owner}
        title={title}
        support={support}
        primaryCta={primaryCta}
        quietLink={quietLink}
        note={note}
        stageTestId={mediaTestId}
        stageFit={stageFit}
        footer={footer}
        opening={kind === 'route' ? 'route' : 'stage'}
        routeLink={routeLink}
        routePlaces={routePlaces}
        mediaTestId={mediaTestId}
      >
        {children}
      </MarketingCenteredStageHero>
    );
  }

  return (
    <div
      data-accent='ion'
      data-hero-kind={kind}
      className='marketing-feature-hero marketing-hero-dock'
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
          <MarketingHeroCopy
            align='left'
            headingId={headingId}
            title={title}
            support={support}
            primaryCta={primaryCta}
            quietLink={quietLink}
            note={note}
          />
        </div>
        <HeroMedia kind={kind} mediaTestId={mediaTestId} backdrop={backdrop}>
          {children}
        </HeroMedia>
      </MarketingHero>
      {footer}
    </div>
  );
}
