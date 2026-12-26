import { ArtworkFallbackTile } from '@/components/atoms/ArtworkFallbackTile';

export function ReleaseCovers() {
  return (
    <div className='flex items-end justify-center pb-1'>
      <ArtworkFallbackTile
        seed='haze'
        size='thumbnail'
        className='size-12 -rotate-12 rounded-md'
      />
      <ArtworkFallbackTile
        seed='orbit'
        size='thumbnail'
        className='z-10 -mx-3 -translate-y-1 size-12 rounded-md'
      />
      <ArtworkFallbackTile
        seed='dusk'
        size='thumbnail'
        className='size-12 rotate-12 rounded-md'
      />
    </div>
  );
}
