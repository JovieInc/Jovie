import {
  Calendar,
  Ellipsis,
  House,
  Music2,
  Share2,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { MarketingPhoneFrame } from '@/components/marketing/MarketingFeatureLayouts';
import { Avatar } from '@/components/molecules/Avatar/Avatar';
import type { resolveArtist } from './artist';

type Artist = Awaited<ReturnType<typeof resolveArtist>>;

export function ClaimPhone({ artist }: Readonly<{ artist: Artist }>) {
  const [first, ...rest] = artist.releases;
  return (
    <div className='why-stage'>
      <MarketingPhoneFrame
        className={first ? 'why-phone' : 'why-phone why-phone-short'}
      >
        <div className='flex justify-end gap-5' aria-hidden>
          <Share2 size={16} />
          <Ellipsis size={16} />
        </div>
        <div className='flex flex-col items-center gap-2'>
          <Avatar
            size='2xl'
            src={artist.avatarSrc}
            alt=''
            name={artist.displayName}
          />
          <p className='mt-1 line-clamp-2 text-balance break-words text-2xl'>
            {artist.displayName}
          </p>
          <p className='text-xs text-on-media/80'>jov.ie/{artist.handle}</p>
        </div>
        <div
          className='mt-12 flex items-center justify-around rounded-full bg-black/40 py-2 ring-1 ring-white/10'
          aria-hidden
        >
          <House size={18} />
          <Music2 size={18} />
          <Calendar size={18} />
          <UserRound size={18} />
        </div>
        {first && (
          <div className='mt-6 flex gap-4 text-start'>
            <Avatar
              shape='artwork'
              size='display-md'
              src={first.artworkUrl}
              name={first.title}
              alt=''
            />
            <div className='flex min-w-0 flex-1 flex-col'>
              <p className='line-clamp-2 break-words text-lg font-semibold'>
                {first.title}
              </p>
              <p className='text-xs capitalize text-on-media/80'>
                {first.releaseType}
              </p>
              <span className='mt-auto rounded-full bg-btn-primary py-2 text-center text-xs font-semibold text-btn-primary-foreground'>
                Listen
              </span>
            </div>
          </div>
        )}
        {rest.map(release => (
          <p key={release.id} className='mt-6 truncate text-start text-sm'>
            {release.title}
          </p>
        ))}
        <div className='absolute inset-x-4 bottom-6 flex items-center justify-between gap-2 rounded-2xl border border-subtle bg-surface-1 px-3 py-5 text-start text-xs'>
          <p>
            <strong>This profile is unclaimed.</strong>
            <br />
            Is it yours?
          </p>
          <Link
            className='shrink-0 rounded-full bg-btn-primary px-3 py-3 font-semibold text-btn-primary-foreground focus-ring-themed'
            href={artist.href}
          >
            Claim Profile
          </Link>
        </div>
      </MarketingPhoneFrame>
    </div>
  );
}
