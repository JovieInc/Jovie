import type { ReactElement, ReactNode } from 'react';
import { ImageryStage } from './ImageryStage';
import {
  type MarketingHeroLink,
  MarketingPrimaryCta,
} from './MarketingCenteredStageHero';
import './MarketingFeatureLayout.css';

export interface MarketingFeatureBesideProps {
  readonly headingId: string;
  readonly owner: string;
  readonly title: string;
  /** One sentence under the title; leave out when the title says it all. */
  readonly support?: string;
  readonly children: ReactNode;
  /** Product in columns 1 to 7, words in 8 to 12. */
  readonly flip?: boolean;
}

/** Beside: words in columns 1 to 5, product in 6 to 12. Flip swaps them. */
export function MarketingFeatureBeside({
  headingId,
  owner,
  title,
  support,
  children,
  flip = false,
}: Readonly<MarketingFeatureBesideProps>) {
  return (
    <section
      aria-labelledby={headingId}
      className='marketing-feature-layout marketing-feature-section'
      data-accent='ion'
      data-flip={flip ? 'true' : 'false'}
      data-marketing-owner={owner}
      data-marketing-variant={flip ? 'beside-left' : 'beside-right'}
      data-testid='marketing-section-feature-layout'
    >
      <div
        className='public-container marketing-feature-grid marketing-feature-beside'
        data-flip={flip ? 'true' : 'false'}
      >
        <div className='marketing-feature-beside__copy'>
          <h2
            id={headingId}
            className='marketing-feature-section-title marketing-h1-max-two-lines text-balance text-primary-token'
          >
            {title}
          </h2>
          {support ? (
            <p className='marketing-feature-lede mt-5 text-secondary-token'>
              {support}
            </p>
          ) : null}
        </div>
        <div className='marketing-feature-beside__product'>{children}</div>
      </div>
    </section>
  );
}

export interface MarketingFeatureOverTimeState {
  readonly id: string;
  readonly label: string;
  readonly product: ReactNode;
}

export interface MarketingFeatureOverTimeProps {
  readonly headingId: string;
  readonly owner: string;
  readonly title: string;
  /** One sentence under the title; leave out when the title says it all. */
  readonly support?: string;
  /** Two states, or three. */
  readonly states:
    | readonly [MarketingFeatureOverTimeState, MarketingFeatureOverTimeState]
    | readonly [
        MarketingFeatureOverTimeState,
        MarketingFeatureOverTimeState,
        MarketingFeatureOverTimeState,
      ];
  /** Index of the state whose joining line uses the page accent. */
  readonly accentIndex?: 1 | 2;
}

/** Over time: one link in two or three states, joined by thin lines. */
export function MarketingFeatureOverTime({
  headingId,
  owner,
  title,
  support,
  states,
  accentIndex = 1,
}: Readonly<MarketingFeatureOverTimeProps>) {
  return (
    <section
      aria-labelledby={headingId}
      className='marketing-feature-layout marketing-feature-section'
      data-accent='ion'
      data-marketing-owner={owner}
      data-marketing-variant='over-time'
      data-testid='marketing-section-feature-layout'
    >
      <div className='public-container'>
        <div className='marketing-feature-wide__copy'>
          <h2
            id={headingId}
            className='marketing-feature-section-title marketing-h1-max-two-lines text-balance text-primary-token'
          >
            {title}
          </h2>
          {support ? (
            <p className='marketing-feature-lede mt-5 text-secondary-token'>
              {support}
            </p>
          ) : null}
        </div>
        <div
          className='marketing-feature-over-time__states'
          data-count={states.length}
        >
          {states.map((state, index) => (
            <div key={state.id} className='contents'>
              {index > 0 ? (
                <span
                  aria-hidden='true'
                  className={
                    index === accentIndex
                      ? 'marketing-feature-line marketing-feature-line--accent marketing-feature-over-time__join'
                      : 'marketing-feature-line marketing-feature-over-time__join'
                  }
                />
              ) : null}
              <figure>
                {state.product}
                <figcaption className='marketing-feature-meta mt-4 text-center text-secondary-token'>
                  {state.label}
                </figcaption>
              </figure>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export interface MarketingFeatureWideProps {
  readonly headingId: string;
  readonly owner: string;
  readonly title: string;
  /** One sentence under the title; leave out when the title says it all. */
  readonly support?: string;
  readonly children: ReactNode;
}

/** Wide: words centred, one product under them. */
export function MarketingFeatureWide({
  headingId,
  owner,
  title,
  support,
  children,
}: Readonly<MarketingFeatureWideProps>) {
  return (
    <section
      aria-labelledby={headingId}
      className='marketing-feature-layout marketing-feature-section'
      data-accent='ion'
      data-marketing-owner={owner}
      data-marketing-variant='wide-under'
      data-testid='marketing-section-feature-layout'
    >
      <div className='public-container marketing-feature-grid'>
        <div className='marketing-feature-wide__copy'>
          <h2
            id={headingId}
            className='marketing-feature-section-title marketing-h1-max-two-lines text-balance text-primary-token'
          >
            {title}
          </h2>
          {support ? (
            <p className='marketing-feature-lede mt-5 text-secondary-token'>
              {support}
            </p>
          ) : null}
        </div>
        <div className='marketing-feature-wide__product'>{children}</div>
      </div>
    </section>
  );
}

export interface MarketingFeatureClosingProps {
  readonly headingId: string;
  readonly owner: string;
  readonly title: string;
  readonly primaryCta: MarketingHeroLink | ReactElement;
  /** Already-baked, out-of-focus cover. Never blur album art in CSS. */
  readonly coverSrc: string;
  readonly coverAlt?: string;
}

/** Closing: the release cover far out of focus, words, one button. */
export function MarketingFeatureClosing({
  headingId,
  owner,
  title,
  primaryCta,
  coverSrc,
  coverAlt = '',
}: Readonly<MarketingFeatureClosingProps>) {
  return (
    <section
      aria-labelledby={headingId}
      className='marketing-feature-layout marketing-feature-section marketing-feature-closing'
      data-accent='ion'
      data-marketing-owner={owner}
      data-marketing-variant='closing-cover'
      data-testid='marketing-section-feature-layout'
    >
      <div
        aria-hidden={coverAlt === ''}
        className='marketing-feature-closing__cover'
      >
        <ImageryStage
          src={coverSrc}
          alt={coverAlt}
          width={640}
          height={640}
          unoptimized
        />
      </div>
      <div className='public-container marketing-feature-grid'>
        <div className='marketing-feature-closing__copy'>
          <h2
            id={headingId}
            className='marketing-feature-section-title marketing-h1-max-two-lines text-balance text-primary-token'
          >
            {title}
          </h2>
          <div className='mt-8'>
            <MarketingPrimaryCta primaryCta={primaryCta} />
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Route opening: the link a visit starts from, as a quiet address chip with
 * a thin line running on toward the phone.
 */
export function MarketingRouteLink({
  address,
  testId,
}: Readonly<{
  /** Shown as written, such as "jov.ie/slow-weather". */
  address: string;
  testId?: string;
}>) {
  return (
    <div className='marketing-route-link' data-testid={testId}>
      <span className='marketing-route-link__chip text-secondary-token'>
        <span className='truncate'>{address}</span>
      </span>
    </div>
  );
}

export interface MarketingRoutePlace {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  /** The place being shown takes the page accent on its line. */
  readonly active?: boolean;
}

/** Route opening: where the link goes, each place on a thin line. */
export function MarketingRoutePlaces({
  places,
  label,
  testId,
}: Readonly<{
  places: readonly MarketingRoutePlace[];
  /** Accessible name for the list. */
  label: string;
  testId?: string;
}>) {
  return (
    <ul
      className='marketing-route-places'
      aria-label={label}
      data-testid={testId}
    >
      {places.map(place => (
        <li
          key={place.id}
          className='marketing-route-places__place'
          data-active={place.active ? 'true' : undefined}
        >
          {place.icon ? (
            <span aria-hidden='true' className='marketing-route-places__icon'>
              {place.icon}
            </span>
          ) : null}
          {place.label}
        </li>
      ))}
    </ul>
  );
}
