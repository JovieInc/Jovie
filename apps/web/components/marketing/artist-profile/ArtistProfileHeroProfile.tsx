'use client';

import dynamic from 'next/dynamic';

// The server sends the finished profile, so its script can load after the page.
const ArtistProfileHeroScreen = dynamic(() =>
  import('./ArtistProfileHeroScreen').then(mod => mod.ArtistProfileHeroScreen)
);

/** The demo profile as one labelled picture, shown for display only. */
export function ArtistProfileHeroProfile({
  label,
}: Readonly<{ label: string }>) {
  return (
    <div role='img' aria-label={label} className='ap-hero__profile'>
      <div
        inert
        className='ap-hero__profile-surface'
        data-marketing-heading-matrix-decorative
      >
        <ArtistProfileHeroScreen />
      </div>
    </div>
  );
}
