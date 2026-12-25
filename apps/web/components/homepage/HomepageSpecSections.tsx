import type { ReactNode } from 'react';
import { HomepageStoryHero } from '@/components/homepage/HomepageEditorial';
import { StageMotion } from '@/components/homepage/v3/StageMotion';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import type {
  MarketingPageSection,
  MarketingPageSections,
} from '@/lib/content-records/marketing-page';

/**
 * First screen only. Sections 2–6 render from the stacked child.
 */
function renderHero(entry: MarketingPageSection, headingId: string): ReactNode {
  if (entry.section !== 'hero') return null;
  return (
    <HomepageStoryHero
      key='hero'
      headingId={headingId}
      copy={{ ...HOMEPAGE_EDITORIAL_COPY.hero, ...entry.copy }}
    />
  );
}

export function HomepageSpecSections({
  sections,
  headingId = 'home-hero-heading',
}: Readonly<{
  sections: MarketingPageSections;
  headingId?: string;
}>) {
  return (
    <>
      {sections.map(entry => renderHero(entry, headingId))}
      <StageMotion paletteQuery='releases' paletteTarget='Releases' />
    </>
  );
}
