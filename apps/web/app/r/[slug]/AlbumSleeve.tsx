import Link from 'next/link';
import type { getReleaseTrackList } from '@/app/[username]/[slug]/_lib/data';
import { formatDuration } from '@/lib/utils/formatDuration';

export interface AlbumDetails {
  readonly totalTracks?: number | null;
  readonly tracks: Awaited<ReturnType<typeof getReleaseTrackList>>;
}

export function AlbumSleeve({
  album: { totalTracks, tracks },
  href,
}: Readonly<{ album: AlbumDetails; href?: string }>) {
  const summary = ['Album'];
  if (totalTracks && totalTracks > 0) {
    summary.push(`${totalTracks} ${totalTracks === 1 ? 'song' : 'songs'}`);
    if (
      tracks.length === totalTracks &&
      tracks.every(track => track.durationMs && track.durationMs > 0)
    ) {
      const minutes = Math.round(
        tracks.reduce((sum, track) => sum + (track.durationMs ?? 0), 0) / 60000
      );
      if (minutes)
        summary.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);
    }
  }
  const songs = tracks.filter(track => track.title.trim() && track.slug);
  const split = Math.ceil(songs.length / 2);
  return (
    <>
      <p className='mt-1 text-sm leading-5 text-secondary-token tabular-nums'>
        {summary.join(', ')}
      </p>
      {href &&
        [songs.slice(0, split), songs.slice(split)].map((side, index) =>
          side.length ? (
            <ol
              key={side[0].slug}
              className='album-side'
              data-side={index ? 'right' : 'left'}
            >
              {side.map(track => (
                <li key={track.slug}>
                  <Link
                    href={`${href}/${encodeURIComponent(track.slug)}`}
                    className='flex h-10 items-center gap-3.5 focus-ring-themed'
                  >
                    <span className='tabular-nums'>{track.trackNumber}</span>
                    <span className='min-w-0 flex-1 truncate'>
                      {track.title}
                    </span>
                    {track.durationMs && track.durationMs > 0 ? (
                      <span className='tabular-nums'>
                        {formatDuration(track.durationMs)}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ol>
          ) : null
        )}
    </>
  );
}
