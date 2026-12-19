import type { ReactNode } from 'react';
import './MarketingRouteHero.css';
import { MarketingContainer } from './MarketingContainer';
import { MarketingHero } from './MarketingHero';

export interface MarketingRouteImageHeroProps {
  /** Route key: derives `<id>-hero` test id and `<id>-hero-heading` heading id. */
  readonly id: string;
  /** Decorative full-bleed background image, owned by the route. */
  readonly media: ReactNode;
  readonly accent: 'purple' | 'pink';
  /** Eyebrow element, rendered as given above the heading. */
  readonly eyebrow: ReactNode;
  readonly title: ReactNode;
  readonly lede: ReactNode;
  /** Optional actions rendered under the lede. */
  readonly children?: ReactNode;
}

/** Inset, image-backed route hero shared by the developer docs routes. */
export function MarketingRouteImageHero({
  id,
  media,
  accent,
  eyebrow,
  title,
  lede,
  children,
}: MarketingRouteImageHeroProps) {
  const headingId = `${id}-hero-heading`;

  return (
    <MarketingHero
      variant='unstyled'
      headingId={headingId}
      testId={`${id}-hero`}
      className='marketing-hero-dock marketing-hero-dock--inset relative w-full overflow-hidden pt-20 pb-16 sm:pt-24 sm:pb-24 lg:pt-28 lg:pb-32'
    >
      <div className='marketing-route-hero__media' aria-hidden='true'>
        {media}
      </div>
      <div className='marketing-route-hero__scrim' aria-hidden='true' />
      <div
        className={`marketing-route-hero__accent marketing-route-hero__accent--${accent}`}
        aria-hidden='true'
      />
      <MarketingContainer
        width='page'
        className='marketing-route-hero__content'
      >
        {eyebrow}
        <h1
          id={headingId}
          className='system-b-marketing-route-title mt-6 max-w-3xl text-primary-token line-clamp-2'
        >
          {title}
        </h1>
        <p className='mt-6 max-w-2xl text-lg leading-relaxed text-secondary-token'>
          {lede}
        </p>
        {children}
      </MarketingContainer>
    </MarketingHero>
  );
}
