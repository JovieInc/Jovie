import Image from 'next/image';
import { StudioFrame } from './studio-frame';

// Real released artwork only: showcase tiles never fall back to gradients.
const LIBRARY_ASSETS = [
  {
    title: 'The Deep End Cover',
    type: 'Artwork',
    status: 'Approved',
    art: '/img/releases/the-deep-end.jpg',
  },
  {
    title: 'Never Say a Word Cover',
    type: 'Artwork',
    status: 'Review',
    art: '/img/releases/never-say-a-word.jpg',
  },
  {
    title: 'Tomorrow Sounds Cover',
    type: 'Artwork',
    status: 'Ready',
    art: '/img/releases/tomorrow-sounds.jpg',
  },
] as const;

export function LibraryViewPreview() {
  return (
    <StudioFrame className='p-4'>
      <div className='mb-4 flex items-center justify-between gap-3'>
        <div>
          <p className='text-[18px] font-semibold tracking-[-0.01em]'>
            Library
          </p>
          <p className='mt-1 text-xs text-white/50'>
            Release-native assets, sorted for launch work.
          </p>
        </div>
        <div className='rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-white/55'>
          28 Assets
        </div>
      </div>
      <div className='grid gap-3 sm:grid-cols-3'>
        {LIBRARY_ASSETS.map(asset => (
          <article
            key={asset.title}
            className='overflow-hidden rounded-lg border border-white/10 bg-white/[0.035]'
          >
            <div className='relative h-32 bg-surface-1'>
              <Image
                src={asset.art}
                alt={asset.title}
                fill
                sizes='(min-width: 640px) 33vw, 100vw'
                className='object-cover'
              />
            </div>
            <div className='space-y-2 p-3'>
              <p className='truncate text-xs font-medium'>{asset.title}</p>
              <div className='flex items-center justify-between gap-2 text-xs text-white/62'>
                <span>{asset.type}</span>
                <span>{asset.status}</span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </StudioFrame>
  );
}
