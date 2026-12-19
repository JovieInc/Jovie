// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { HomepageRound2Headline } from './HomepageRound2Headline';
import { HomepageRound2SectionFrame } from './HomepageRound2SectionFrame';

export interface HomepageRound2ProductSectionCopy {
  readonly id: string;
  readonly headline: string;
  readonly body: string;
}

/** Shared round-2 product section: headline + body copy over one visual. */
export function HomepageRound2ProductSection({
  copy,
  align = 'start',
  visualClassName,
  visualTestId,
  children,
}: Readonly<{
  copy: HomepageRound2ProductSectionCopy;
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
          align === 'center' ? 'homepage-r2-section__copy--center' : null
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
