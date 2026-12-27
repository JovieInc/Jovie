import { ArtistStoryClaim } from '@/components/marketing/ArtistStoryClaim';
import { MarketingFeatureHeroBackdrop } from '@/components/marketing/MarketingFeatureHeroBackdrop';
import '@/styles/system-b-app.css';

import { CommandPalettePanel } from '@/components/features/commands/CommandPalettePanel';
import {
  MarketingFeatureWide,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';

import { SEARCH_STORY as story } from '@/data/marketing/artistStories';
import { CommandPaletteSurface } from '@/lib/marketing/CommandPaletteSurface';
import '@/components/marketing/ArtistStory.css';

const owner =
  'apps/web/app/(marketing)/product/command-palette/CommandPaletteLanding.tsx';

export function CommandPaletteLanding() {
  return (
    <div className='feature-story story-search' data-accent='ultra'>
      <section
        className='story-hero'
        data-testid='marketing-section-hero'
        data-marketing-owner={owner}
        data-marketing-variant='centered-stage'
      >
        <MarketingWords
          hero
          headingId='search-title'
          title={story.title}
          support={story.support}
        />
        <ArtistStoryClaim />
        <div className='story-panel'>
          <CommandPalettePanel />
        </div>
      </section>
      <MarketingFeatureWide
        headingId='search-find'
        owner={owner}
        section='capture'
        {...story.find}
      >
        <div className='story-panel'>
          <CommandPaletteSurface initialQuery='Night F' />
        </div>
      </MarketingFeatureWide>
      <MarketingFeatureWide
        headingId='search-ask'
        owner={owner}
        section='capture'
        {...story.ask}
      >
        <div className='story-panel'>
          <CommandPaletteSurface initialQuery='Generate' />
        </div>
      </MarketingFeatureWide>
      <section
        className='story-end'
        data-testid='marketing-section-cta'
        data-marketing-owner={owner}
        data-marketing-variant='final-single-claim'
      >
        <MarketingFeatureHeroBackdrop picture='rainy-window' />
        <MarketingWords headingId='search-close' {...story.close} />
        <ArtistStoryClaim />
      </section>
    </div>
  );
}
