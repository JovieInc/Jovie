import { Fragment, type ReactNode } from 'react';
import {
  type HomepageChapter,
  type HomepageChapterId,
  HomepageInviteClose,
  HomepageProfileChapter,
  HomepageReleasesChapter,
  HomepageStoryHero,
  homepageChapters,
} from '@/components/homepage/HomepageEditorial';
import { HomepageMeasuredSpecs } from '@/components/homepage/v3/HomepageMeasuredSpecs';
import { HOME_SPEC } from '@/components/homepage/v3/home-spec';
import { StageMotion } from '@/components/homepage/v3/StageMotion';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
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
// Published records can predate the registry-owned count.
function streamingServiceCopy(text: string) {
  return text.replace(
    /\b\d+\+?(?=\s+supported\s+streaming\s+services\b)/gi,
    String(HOME_SPEC.listen)
  );
}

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
          copy={{
            ...HOMEPAGE_EDITORIAL_COPY.hero,
            ...entry.copy,
            subhead: streamingServiceCopy(entry.copy.subhead),
          }}
          chapters={chapters}
        />
      );
    case 'feature-split':
      return (
        <HomepageProfileChapter
          key='feature-split'
          copy={{
            headline: streamingServiceCopy(entry.copy.headline),
            body: streamingServiceCopy(entry.copy.body),
          }}
          number={number('feature-split')}
        />
      );
    case 'product-gallery':
      return (
        <HomepageReleasesChapter
          key='product-gallery'
          copy={{
            headline: streamingServiceCopy(entry.copy.headline),
            body: streamingServiceCopy(entry.copy.body),
          }}
          number={number('product-gallery')}
        />
      );
    case 'cta':
      return (
        <HomepageInviteClose
          key='cta'
          copy={{
            headline: streamingServiceCopy(entry.copy.headline),
            subhead: streamingServiceCopy(entry.copy.subhead),
          }}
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
      {sections.map(entry =>
        entry.section === 'product-gallery' ? (
          <Fragment key={entry.section}>
            {renderSection(entry, headingId, chapters)}
            <HomepageMeasuredSpecs listenServices={HOME_SPEC.listen} />
          </Fragment>
        ) : (
          renderSection(entry, headingId, chapters)
        )
      )}
      <StageMotion paletteQuery='releases' paletteTarget='Releases' />
    </>
  );
}
