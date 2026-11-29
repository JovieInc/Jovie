import type { ReactNode } from 'react';
import {
  type HomepageChapter,
  type HomepageChapterId,
  HomepageInviteClose,
  HomepageProfileChapter,
  HomepageReleasesChapter,
  HomepageStoryHero,
  homepageChapters,
} from '@/components/homepage/HomepageEditorial';
import { StageMotion } from '@/components/homepage/v3/StageMotion';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import { HOMEPAGE_PRODUCT_UI } from '@/data/homepageProductUi';
import type {
  MarketingPageSection,
  MarketingPageSections,
} from '@/lib/content-records/marketing-page';

/**
 * Renders a homepage spec (`lib/content-records/marketing-page.ts`) with the
 * registered DS section components. A spec only fills copy slots and picks
 * order; components, layout, imagery, links and the locked headline stay in
 * code.
 */
function renderSection(
  entry: MarketingPageSection,
  headingId: string,
  chapters: readonly HomepageChapter[]
): ReactNode {
  const number = (id: HomepageChapterId) =>
    chapters.find(chapter => chapter.id === id)?.number;
  switch (entry.section) {
    case 'hero':
      return (
        <HomepageStoryHero
          key='hero'
          headingId={headingId}
          copy={{ ...HOMEPAGE_EDITORIAL_COPY.hero, ...entry.copy }}
          chapters={chapters}
        />
      );
    case 'feature-split':
      return (
        <HomepageProfileChapter
          key='feature-split'
          copy={entry.copy}
          number={number('feature-split')}
        />
      );
    case 'product-gallery':
      return (
        <HomepageReleasesChapter
          key='product-gallery'
          copy={entry.copy}
          number={number('product-gallery')}
        />
      );
    case 'cta':
      return (
        <HomepageInviteClose
          key='cta'
          copy={entry.copy}
          number={number('cta')}
        />
      );
  }
}

export function HomepageSpecSections({
  sections,
  headingId = 'home-hero-heading',
}: Readonly<{
  sections: MarketingPageSections;
  headingId?: string;
}>) {
  // Number the chapters in the order this spec renders them.
  const chapters = homepageChapters(
    sections.flatMap(entry => (entry.section === 'hero' ? [] : [entry.section]))
  );
  return (
    <>
      {sections.map(entry => renderSection(entry, headingId, chapters))}
      <StageMotion
        paletteQuery={HOMEPAGE_PRODUCT_UI.palette.query}
        paletteTarget={HOMEPAGE_PRODUCT_UI.palette.queryTarget}
      />
    </>
  );
}
