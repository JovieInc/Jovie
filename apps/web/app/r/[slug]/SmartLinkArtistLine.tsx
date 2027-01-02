import Link from 'next/link';
import { CreditList } from '@/components/molecules/CreditList';
import { canonicalizeReleaseArtistHandle } from '@/lib/profile/opaque-internal-profile-handle';
import type { FeaturedArtist } from './ReleaseLandingPage';

function SmartLinkCreditName({
  name,
  handle,
  ownerHandle,
  ownerName,
}: Readonly<{
  name: string;
  handle: string | null;
  ownerHandle: string | null;
  ownerName: string;
}>) {
  const hrefHandle = canonicalizeReleaseArtistHandle({
    handle,
    name,
    ownerHandle,
    ownerName,
  });
  if (hrefHandle) {
    return (
      <Link
        href={`/${hrefHandle}`}
        className='text-on-media/70 transition-colors hover:text-on-media/90'
      >
        {name}
      </Link>
    );
  }

  return <span className='text-on-media/70'>{name}</span>;
}

function creditHandlesByName(artists: readonly FeaturedArtist[]) {
  const handles = new Map<string, string | null>();
  for (const artist of artists) {
    const name = artist.name.trim();
    if (name && !handles.has(name)) handles.set(name, artist.handle ?? null);
  }
  return handles;
}

export function SmartLinkArtistLine({
  artist,
  primaryArtists,
  featuredArtists,
}: Readonly<{
  artist: { name: string; handle: string | null };
  primaryArtists?: readonly FeaturedArtist[];
  featuredArtists?: readonly FeaturedArtist[];
}>) {
  const hasFeatured = featuredArtists && featuredArtists.length > 0;
  const bylineArtists =
    primaryArtists && primaryArtists.length > 0 ? primaryArtists : [artist];
  const bylineHandleByName = creditHandlesByName(bylineArtists);
  const featuredHandleByName = creditHandlesByName(featuredArtists ?? []);

  return (
    <p
      className='mt-1 text-sm font-book [text-shadow:0_1px_8px_rgba(0,0,0,0.3)]'
      data-testid='smart-link-artist-byline'
    >
      <CreditList
        names={bylineArtists.map(entry => entry.name)}
        renderName={name => (
          <SmartLinkCreditName
            name={name}
            handle={bylineHandleByName.get(name) ?? null}
            ownerHandle={artist.handle}
            ownerName={artist.name}
          />
        )}
        literalClassName='text-on-media/70'
      />
      {hasFeatured ? (
        <>
          <span className='text-on-media/70'> feat. </span>
          <CreditList
            names={featuredArtists.map(entry => entry.name)}
            renderName={name => (
              <SmartLinkCreditName
                name={name}
                handle={featuredHandleByName.get(name) ?? null}
                ownerHandle={artist.handle}
                ownerName={artist.name}
              />
            )}
            literalClassName='text-on-media/70'
          />
        </>
      ) : null}
    </p>
  );
}
