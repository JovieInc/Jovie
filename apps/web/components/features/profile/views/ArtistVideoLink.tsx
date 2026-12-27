'use client';

import Image from 'next/image';
import { useState } from 'react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import type { ArtistVideo } from '@/lib/youtube-library/artist-video';

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

function duration(seconds: number | null) {
  if (!seconds || seconds < 0) return null;
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map((n, i) => (i ? String(n).padStart(2, '0') : n)).join(':');
}

export function ArtistVideoLink({
  video,
  layout,
}: {
  readonly video: ArtistVideo;
  readonly layout: 'shelf' | 'row';
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const shelf = layout === 'shelf';
  const date = video.publishedAt ? (
    <time
      dateTime={video.publishedAt}
      className={shelf ? undefined : 'profile-song-row-year text-end'}
    >
      {dateFormat.format(new Date(video.publishedAt))}
    </time>
  ) : null;
  return (
    <a
      href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`}
      target='_blank'
      rel='noopener noreferrer'
      className='flex min-w-0 gap-3 focus-visible:outline-2 focus-visible:outline-focus focus-visible:-outline-offset-2'
      style={
        shelf
          ? { width: 216, flexDirection: 'column' }
          : { height: 86, alignItems: 'center' }
      }
    >
      {video.thumbnail && failed !== video.thumbnail ? (
        <Image
          unoptimized
          src={video.thumbnail}
          alt=''
          loading='lazy'
          width={shelf ? 216 : 128}
          height={shelf ? 122 : 72}
          className='shrink-0 object-cover'
          style={{
            width: shelf ? 216 : 128,
            height: 'auto',
            aspectRatio: '16 / 9',
            borderRadius: shelf ? 10 : 8,
          }}
          onError={() => setFailed(video.thumbnail)}
        />
      ) : null}
      <span className='flex min-w-0 flex-1 flex-col gap-1'>
        <span
          className={`profile-song-row-title ${shelf ? 'truncate' : 'line-clamp-2'}`}
          dir='auto'
          title={video.title}
        >
          {video.title}
        </span>
        <span className='profile-song-row-type flex items-center gap-1.5'>
          <SocialIcon platform='youtube' size={16} aria-hidden />
          <span className='sr-only'>Watch on YouTube (opens in a new tab)</span>
          {shelf ? date : <bdi>{duration(video.durationSeconds)}</bdi>}
        </span>
      </span>
      {!shelf && date}
    </a>
  );
}
