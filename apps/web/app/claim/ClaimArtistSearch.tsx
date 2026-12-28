'use client';

import { Button, buttonVariants, Input } from '@jovie/ui';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { createContext, type ReactNode, use, useId } from 'react';
import { Avatar } from '@/components/molecules/Avatar/Avatar';
import { APP_ROUTES } from '@/constants/routes';
import { buildClaimProfileStartHref } from '@/data/marketingCtaIntents';
import type { SpotifyArtistResult } from '@/lib/contracts/api';
import { useArtistSearchQuery } from '@/lib/queries/useArtistSearchQuery';

const SEARCH_DEBOUNCE_MS = 300;
const SEARCH_LIMIT = 6;
const SEARCH_MIN_QUERY_LENGTH = 2;

function claimStartHref(
  artist: SpotifyArtistResult,
  pageLayout: boolean
): string {
  if (pageLayout) {
    // Public acquisition uses the free opener. Only /claim sets paid intent.
    const params = new URLSearchParams({
      spotify_url: `https://open.spotify.com/artist/${artist.id}`,
      artist_name: artist.name,
    });
    return `${buildClaimProfileStartHref()}&${params}`;
  }
  return `${APP_ROUTES.CLAIM_START}?spotify=${encodeURIComponent(artist.id)}`;
}

function formatFollowers(followers: number | undefined): string | null {
  if (!followers) return null;
  return `${new Intl.NumberFormat('en-US', { notation: 'compact' }).format(followers)} followers`;
}

interface ArtistRowProps {
  readonly artist: SpotifyArtistResult;
}

function ArtistRow({ artist }: ArtistRowProps) {
  const pageLayout = use(ClaimArtistSearchPageContext);
  const followers = formatFollowers(artist.followers);
  const owned = artist.isClaimedByCurrentUser === true;
  const takenByOther = artist.isClaimed === true && !owned;

  let trailing: ReactNode;
  if (owned) {
    trailing = (
      <span className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
        Open
      </span>
    );
  } else if (takenByOther) {
    trailing = (
      <span className='text-xs font-medium text-tertiary-token'>Claimed</span>
    );
  } else {
    trailing = (
      <span
        className={buttonVariants({ variant: 'secondary', size: 'sm' })}
        data-testid='claim-artist-option-cta'
      >
        Claim
      </span>
    );
  }

  const content = (
    <>
      {pageLayout && !artist.imageUrl ? null : (
        <Avatar
          src={artist.imageUrl ?? null}
          alt={artist.name}
          name={artist.name}
          size='md'
        />
      )}
      <span className='min-w-0 flex-1'>
        <span className='block wrap-anywhere text-app font-medium text-primary-token'>
          {artist.name}
        </span>
        {owned ? (
          <span className='block text-xs text-tertiary-token'>
            Your profile
          </span>
        ) : followers ? (
          <span className='block text-xs tabular-nums text-tertiary-token'>
            {followers}
          </span>
        ) : null}
      </span>
      {trailing}
    </>
  );

  const rowClassName = pageLayout
    ? 'claim-you-search-row flex min-h-11 items-center gap-3 px-1 py-2'
    : 'flex min-h-11 items-center gap-3 rounded-xl border border-subtle bg-surface-1 px-3 py-2';

  if (takenByOther) {
    return (
      <li>
        <div
          className={`${rowClassName} opacity-60`}
          aria-disabled='true'
          data-testid='claim-artist-claimed'
        >
          {content}
        </div>
      </li>
    );
  }

  // The whole row is the link; the trailing pill only shows the action.
  return (
    <li>
      <Link
        href={owned ? APP_ROUTES.DASHBOARD : claimStartHref(artist, pageLayout)}
        prefetch={false}
        className={`${rowClassName} focus-ring-themed ${pageLayout ? 'hover:bg-transparent' : 'hover:bg-surface-2'}`}
        data-testid={owned ? 'claim-artist-owned' : 'claim-artist-option'}
      >
        {content}
      </Link>
    </li>
  );
}

const ClaimArtistSearchPageContext = createContext(false);

/** `/you` and `/u` opt the shared search into the page layout. */
export function ClaimArtistSearchPageProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <ClaimArtistSearchPageContext value={true}>
      {children}
    </ClaimArtistSearchPageContext>
  );
}

/** Shared Spotify search for free onboarding and the paid claim flow. */
export function ClaimArtistSearch() {
  const id = useId();
  // The canonical search hook owns the debounce and the query cache: retyping
  // a previous query is served from cache, and the last results stay on screen
  // while the next query loads.
  const { query, results, search, state } = useArtistSearchQuery({
    debounceMs: SEARCH_DEBOUNCE_MS,
    limit: SEARCH_LIMIT,
    minQueryLength: SEARCH_MIN_QUERY_LENGTH,
  });
  const pageLayout = use(ClaimArtistSearchPageContext);
  const showStatus =
    (state === 'loading' && results.length === 0) ||
    state === 'error' ||
    state === 'empty' ||
    results.length > 0;

  return (
    <div className={pageLayout ? 'claim-you-search' : 'space-y-4'}>
      <div className={pageLayout ? 'claim-you-search-field' : 'space-y-2'}>
        <label
          htmlFor={id}
          className={
            pageLayout
              ? 'sr-only'
              : 'block text-xs font-medium text-secondary-token'
          }
        >
          Find your artist on Spotify
        </label>
        <div className={pageLayout ? 'claim-you-search-control' : undefined}>
          {pageLayout ? (
            <Search aria-hidden='true' className='claim-you-search-icon' />
          ) : null}
          <Input
            id={id}
            type='search'
            value={query}
            onChange={event => search(event.target.value)}
            placeholder='Artist name'
            autoComplete='off'
            data-testid='claim-artist-search'
          />
        </div>
      </div>

      {pageLayout && showStatus ? (
        <div
          aria-live='polite'
          aria-busy={state === 'loading'}
          className='claim-you-search-results'
        >
          <ClaimArtistSearchStatus
            loading={state === 'loading'}
            error={state === 'error'}
            empty={state === 'empty'}
            results={results}
          />
        </div>
      ) : null}

      {pageLayout ? null : (
        <div
          aria-live='polite'
          aria-busy={state === 'loading'}
          className='min-h-6'
        >
          <ClaimArtistSearchStatus
            loading={state === 'loading'}
            error={state === 'error'}
            empty={state === 'empty'}
            results={results}
          />
        </div>
      )}

      {pageLayout ? (
        <Link
          href={buildClaimProfileStartHref()}
          prefetch={false}
          data-testid='claim-create-profile'
          className='claim-you-search-create press'
        >
          Not on Spotify? Create your profile
        </Link>
      ) : (
        <Button asChild variant='secondary' size='lg' className='w-full'>
          <Link
            href={`${APP_ROUTES.CLAIM_START}?new=1`}
            prefetch={false}
            data-testid='claim-create-profile'
          >
            Not on Spotify? Create your profile
          </Link>
        </Button>
      )}
    </div>
  );
}

function ClaimArtistSearchStatus({
  loading,
  error,
  empty,
  results,
}: Readonly<{
  loading: boolean;
  error: boolean;
  empty: boolean;
  results: readonly SpotifyArtistResult[];
}>) {
  return (
    <>
      {/* Keep existing rows in place while the next search loads. */}
      {loading && results.length === 0 ? (
        <p className='text-pretty text-xs text-tertiary-token'>Searching…</p>
      ) : null}
      {error ? (
        <p className='text-pretty text-xs text-secondary-token'>
          Search is unavailable. Try again, or create your profile below.
        </p>
      ) : null}
      {empty ? (
        <p className='text-pretty text-xs text-secondary-token'>
          No artists found. You can create your profile below.
        </p>
      ) : null}
      {results.length > 0 ? (
        <ul
          className={`space-y-2 transition-opacity duration-subtle motion-reduce:transition-none ${loading ? 'opacity-90' : ''}`}
          data-testid='claim-artist-results'
        >
          {results.map(artist => (
            <ArtistRow key={artist.id} artist={artist} />
          ))}
        </ul>
      ) : null}
    </>
  );
}
