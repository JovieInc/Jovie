// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import type { ReactNode } from 'react';
import { MarketingContainer } from '@/components/marketing/MarketingContainer';
import { cn } from '@/lib/utils';
import { HomepageRound2Headline } from './HomepageRound2Headline';

const OWNER = 'apps/web/components/homepage/round2';

export function HomepageRound2SectionFrame({
  anchorId,
  align = 'start',
  rhythm = 'product',
  className,
  children,
}: Readonly<{
  anchorId: string;
  align?: 'start' | 'center';
  rhythm?: 'product' | 'claim';
  className?: string;
  children: ReactNode;
}>) {
  return (
    <section
      id={anchorId}
      className={cn('homepage-r2-section', className)}
      data-testid={`homepage-round2-section-${anchorId}`}
      data-homepage-testid={`homepage-round2-${anchorId}`}
      data-marketing-owner={`${OWNER}/HomepageRound2SectionFrame.tsx`}
      data-marketing-variant='one-picture'
      data-accent='ion'
      data-align={align}
      data-rhythm={rhythm}
      aria-labelledby={`homepage-round2-${anchorId}-heading`}
    >
      <MarketingContainer width='page' className='homepage-r2-section__inner'>
        {children}
      </MarketingContainer>
    </section>
  );
}

/**
 * A round-2 product section: the frame, its headline and body column, and
 * one visual. Sections pass their copy and visual; the layout lives here.
 */
export function HomepageRound2CopySection({
  copy,
  align = 'start',
  visualClassName,
  visualTestId,
  children,
}: Readonly<{
  copy: Readonly<{ id: string; headline: string; body: string }>;
  align?: 'start' | 'center';
  visualClassName: string;
  visualTestId: string;
  children: ReactNode;
}>) {
  return (
    <HomepageRound2SectionFrame align={align} anchorId={copy.id}>
      <div
        className={cn(
          'homepage-r2-section__copy',
          align === 'center' && 'homepage-r2-section__copy--center'
        )}
      >
        <HomepageRound2Headline
          id={`homepage-round2-${copy.id}-heading`}
          text={copy.headline}
        />
        <p className='homepage-r2-section__body'>{copy.body}</p>
      </div>
      <div className={visualClassName} data-testid={visualTestId}>
        {children}
      </div>
    </HomepageRound2SectionFrame>
  );
}
