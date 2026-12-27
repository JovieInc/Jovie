import { Button } from '@jovie/ui';
import Link from 'next/link';
import { APP_ROUTES } from '@/constants/routes';
import { CLAIM_PROFILE } from '@/data/marketing/artistStories';
import { ImageryStage } from './ImageryStage';
import { MarketingWords } from './MarketingFeatureLayouts';

export function ArtistStoryClaim() {
  return (
    <div className='story-action'>
      <Button asChild size='marketing'>
        <Link href={APP_ROUTES.START}>{CLAIM_PROFILE}</Link>
      </Button>
    </div>
  );
}

type Picture =
  | 'about-close'
  | 'about-made-in-la'
  | `${'ask-jovie' | 'card' | 'search'}-${'open' | 'close'}`;

export function ArtistStoryLights({ picture }: Readonly<{ picture: Picture }>) {
  return (
    <ImageryStage
      fill
      unoptimized
      priority={picture.endsWith('-open')}
      sizes='100vw'
      className='story-lights'
      src={`/img/artist-story/${picture}.webp`}
      alt=''
    />
  );
}

export function ArtistStoryOpening({
  page,
  title,
  support,
}: Readonly<{ page: 'ask' | 'search'; title: string; support: string }>) {
  return (
    <>
      <ArtistStoryLights
        picture={page === 'ask' ? 'ask-jovie-open' : 'search-open'}
      />
      <MarketingWords
        hero
        headingId={`${page}-title`}
        title={title}
        support={support}
      />
      <ArtistStoryClaim />
    </>
  );
}
