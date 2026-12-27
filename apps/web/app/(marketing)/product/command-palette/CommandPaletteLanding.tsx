import '@/styles/system-b-app.css';
import { Button } from '@jovie/ui';
import Link from 'next/link';
import { CommandPalettePanel } from '@/components/features/commands/CommandPalettePanel';
import {
  MarketingFeatureWide,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { APP_ROUTES } from '@/constants/routes';
import {
  CLAIM_PROFILE,
  SEARCH_STORY as story,
} from '@/data/marketing/artistStories';
import { CommandPaletteSurface } from '@/lib/marketing/CommandPaletteSurface';
import '@/components/marketing/ArtistStory.css';

const owner =
  'apps/web/app/(marketing)/product/command-palette/CommandPaletteLanding.tsx';

export function CommandPaletteLanding() {
  const action = (
    <div className='story-action'>
      <Button asChild size='marketing'>
        <Link href={APP_ROUTES.START}>{CLAIM_PROFILE}</Link>
      </Button>
    </div>
  );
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
        {action}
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
        <MarketingWords headingId='search-close' {...story.close} />
        {action}
      </section>
    </div>
  );
}
