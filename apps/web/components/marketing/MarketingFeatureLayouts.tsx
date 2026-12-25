import type { ReactNode } from 'react';
import './MarketingFeatureLayout.css';

// Keep these two product layouts independent of the closing CTA and hero stage.
export interface MarketingFeatureBesideProps {
  readonly headingId: string;
  readonly owner: string;
  readonly title: string;
  readonly support: string;
  readonly children: ReactNode;
  /** Product in columns 1 to 7, words in 8 to 12. */
  readonly flip?: boolean;
  /** The homepage binds the existing split-phone variants to this layout. */
  readonly section?: 'feature-layout' | 'feature-split';
}

/** Beside: words in columns 1 to 5, product in 6 to 12. Flip swaps them. */
export function MarketingFeatureBeside({
  headingId,
  owner,
  title,
  support,
  children,
  flip = false,
  section = 'feature-layout',
}: Readonly<MarketingFeatureBesideProps>) {
  const [left, right] =
    section === 'feature-split'
      ? ['phone-left', 'phone-right']
      : ['beside-left', 'beside-right'];
  return (
    <section
      aria-labelledby={headingId}
      className='marketing-feature-layout marketing-feature-section'
      data-accent='ion'
      data-flip={flip ? 'true' : 'false'}
      data-marketing-owner={owner}
      data-marketing-variant={flip ? left : right}
      data-testid={`marketing-section-${section}`}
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

export interface MarketingFeatureWideProps {
  readonly section?: 'feature-layout' | 'product-gallery';
  readonly headingId: string;
  readonly owner: string;
  readonly title: string;
  readonly support: string;
  readonly children: ReactNode;
}

/** Wide: words centred, one product under them. */
export function MarketingFeatureWide({
  section = 'feature-layout',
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
      data-marketing-variant={
        section === 'product-gallery' ? 'single-stage' : 'wide-under'
      }
      data-testid={`marketing-section-${section}`}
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
