import { Button } from '@jovie/ui';
import Link from 'next/link';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { resolveMarketingAuthPrefetch } from '@/data/marketing/authEntryPrefetch';
import { ImageryStage } from './ImageryStage';
import type { MarketingHeroLink } from './MarketingCenteredStageHero';
import './MarketingFeatureLayout.css';

function FeatureCta({
  primaryCta,
}: Readonly<{ primaryCta: MarketingHeroLink | ReactElement }>) {
  if (isValidElement(primaryCta)) {
    return primaryCta;
  }
  return (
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
  );
}

export interface MarketingFeatureBesideProps {
  readonly headingId: string;
  readonly owner: string;
  readonly title: string;
  readonly support: string;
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
          <p className='marketing-feature-lede mt-5 text-secondary-token'>
            {support}
          </p>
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
  readonly support: string;
  readonly states: readonly [
    MarketingFeatureOverTimeState,
    MarketingFeatureOverTimeState,
    MarketingFeatureOverTimeState,
  ];
  /** Index of the state whose joining line uses the page accent. */
  readonly accentIndex?: 0 | 1 | 2;
}

/** Over time: one link, three states, joined by thin lines. */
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
          <p className='marketing-feature-lede mt-5 text-secondary-token'>
            {support}
          </p>
        </div>
        <div className='marketing-feature-over-time__states'>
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
  readonly support: string;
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
          <p className='marketing-feature-lede mt-5 text-secondary-token'>
            {support}
          </p>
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
            <FeatureCta primaryCta={primaryCta} />
          </div>
        </div>
      </div>
    </section>
  );
}
