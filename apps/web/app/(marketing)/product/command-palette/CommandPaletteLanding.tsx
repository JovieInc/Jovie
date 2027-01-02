import { Button } from '@jovie/ui';
import Link from 'next/link';
import { CommandPalettePanel } from '@/components/features/commands/CommandPalettePanel';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import {
  MarketingFeatureWide,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { APP_ROUTES } from '@/constants/routes';
import {
  CLAIM_PROFILE,
  SEARCH_STORY as story,
} from '@/data/commandPaletteCopy';
import { CommandPaletteSurface } from '@/lib/marketing/CommandPaletteSurface';
import '@/styles/system-b-app.css';
import './CommandPaletteLanding.css';

function ArtistStoryClaim() {
  return (
    <div className='story-action'>
      <Button asChild size='marketing'>
        <Link href={APP_ROUTES.START}>{CLAIM_PROFILE}</Link>
      </Button>
    </div>
  );
}

type Picture = 'search-open' | 'search-close';

function ArtistStoryLights({ picture }: Readonly<{ picture: Picture }>) {
  return (
    <ImageryStage
      fill
      unoptimized
      preload={picture === 'search-open'}
      sizes='100vw'
      className='story-lights'
      src={`/img/artist-story/${picture}.webp`}
      alt=''
    />
  );
}

const owner =
  'apps/web/app/(marketing)/product/command-palette/CommandPaletteLanding.tsx';

export function CommandPaletteLanding() {
  return (
    <div className='story-search' data-accent='ultra'>
      <section
        className='story-hero'
        data-testid='marketing-section-hero'
        data-marketing-owner={owner}
        data-marketing-variant='centered-stage'
      >
        <ArtistStoryLights picture='search-open' />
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
        {...story.find}
      >
        <div className='story-panel'>
          <CommandPaletteSurface initialQuery='Night F' />
        </div>
      </MarketingFeatureWide>
      <MarketingFeatureWide headingId='search-ask' owner={owner} {...story.ask}>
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
        <ArtistStoryLights picture='search-close' />
        <MarketingWords headingId='search-close' {...story.close} />
        <ArtistStoryClaim />
      </section>
    </div>
  );
}
