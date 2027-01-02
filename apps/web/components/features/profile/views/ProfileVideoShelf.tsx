import type { ArtistVideo } from '@/lib/youtube-library/artist-video';
import { ArtistVideoLink } from './ArtistVideoLink';

export function ProfileVideoShelf({
  videos,
}: {
  readonly videos: readonly ArtistVideo[];
}) {
  if (!videos.length) return null;
  return (
    <section className='profile-song-rows' aria-label='Videos'>
      <h2 className='mb-3 text-balance text-base font-semibold'>Videos</h2>
      <ul
        className='flex gap-3 overflow-x-auto overscroll-x-contain'
        style={{
          marginInlineEnd: 'calc(-1 * var(--profile-shelf-inset))',
          paddingInlineEnd: 'var(--profile-shelf-inset)',
        }}
      >
        {videos.map(video => (
          <li key={video.id} className='shrink-0'>
            <ArtistVideoLink layout='shelf' video={video} />
          </li>
        ))}
      </ul>
    </section>
  );
}
