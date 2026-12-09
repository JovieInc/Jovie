// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.test.tsx
// @coverage-via apps/web/components/homepage/round2/HomepageRound2Sections.certificate.test.tsx
import type { ReactNode } from 'react';
import { MarketingContainer } from '@/components/marketing/MarketingContainer';
import { cn } from '@/lib/utils';

const OWNER = 'apps/web/components/homepage/round2';

export function HomepageRound2SectionShell({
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
      data-marketing-owner={`${OWNER}/HomepageRound2SectionShell.tsx`}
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
