import type { ArtistVideo } from '@/lib/youtube-library/artist-video';
import { ArtistVideoLink } from './ArtistVideoLink';

export function ProfileVideoRows({
  videos,
}: {
  readonly videos: readonly ArtistVideo[];
}) {
  if (!videos.length) return null;
  return (
    <ul className='profile-song-rows' aria-label='Videos'>
      {videos.map(video => (
        <li key={video.id}>
          <ArtistVideoLink layout='row' video={video} />
        </li>
      ))}
    </ul>
  );
}
