'use client';

import {
  CompositeField,
  HostDrawnInput,
  HostDrawnSelect,
  Spinner as LoadingSpinner,
  PlainButton,
} from '@jovie/ui';
import { X } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useRef } from 'react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { cn } from '@/lib/utils';
import { handleActivationKeyDown } from '@/lib/utils/keyboard';

import type { ArtistSearchModeProps } from './types';
import {
  type UseArtistSearchModeReturn,
  useArtistSearchMode,
} from './useArtistSearchMode';
import { formatFollowers } from './utils';

const ARTIST_SEARCH_LOADING_KEYS = Array.from(
  { length: 3 },
  (_, i) => `artist-search-loading-${i + 1}`
);

export function UniversalLinkInputArtistSearchMode({
  provider,
  creatorName,
  disabled,
  onSelect,
  onExit,
  onQueryChange,
  inputRef,
  focusInput,
}: Readonly<ArtistSearchModeProps>) {
  const mode = useArtistSearchMode({
    provider,
    creatorName,
    onSelect,
    onExit,
    onQueryChange,
    focusInput,
  });

  return (
    <UniversalLinkInputArtistSearchModeView
      {...mode}
      disabled={disabled}
      inputRef={inputRef}
    />
  );
}

export interface UniversalLinkInputArtistSearchModeViewProps
  extends UseArtistSearchModeReturn {
  readonly disabled?: boolean;
  readonly inputRef: React.RefObject<HTMLInputElement | null>;
}

/** Presentational half: renders the search field and results from hook state. */
export function UniversalLinkInputArtistSearchModeView({
  disabled,
  inputRef,
  searchQuery,
  showResults,
  activeResultIndex,
  results,
  state,
  error,
  resultsListRef,
  searchPlatform,
  iconColor,
  iconBg,
  handleSearchInputChange,
  handleSearchKeyDown,
  handleArtistSelect,
  exitSearchMode,
  setActiveResultIndex,
  setShowResults,
}: Readonly<UniversalLinkInputArtistSearchModeViewProps>) {
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    },
    []
  );
  const hideResultsAfterBlur = () => {
    if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    blurTimerRef.current = setTimeout(() => setShowResults(false), 150);
  };
  return (
    <div className={cn('relative w-full', disabled && 'opacity-50')}>
      {/* CompositeField owns the pill frame and its radius-following focus
          ring, so keyboard focus wraps the platform icon, the query and the
          exit button together, never a square ring on the bare input. Type
          and colour live on the wrapper; the HostDrawnInput inherits them. */}
      <div className='text-base font-normal tracking-normal text-primary-token sm:text-app'>
        <CompositeField
          shape='pill'
          size='md'
          surface='field'
          className='w-full'
        >
          <div
            className='flex h-6 w-6 shrink-0 items-center justify-center rounded-full'
            style={{ backgroundColor: iconBg, color: iconColor }}
            aria-hidden='true'
          >
            <SocialIcon
              platform={searchPlatform?.icon || 'spotify'}
              className='w-3.5 h-3.5'
            />
          </div>

          <label htmlFor='artist-search-input' className='sr-only'>
            Search Spotify artists
          </label>
          <HostDrawnInput
            ref={inputRef as React.RefObject<HTMLInputElement>}
            id='artist-search-input'
            type='text'
            placeholder='Search Spotify artists...'
            value={searchQuery}
            onChange={handleSearchInputChange}
            onKeyDown={handleSearchKeyDown}
            onFocus={() => searchQuery.length >= 2 && setShowResults(true)}
            onBlur={hideResultsAfterBlur}
            disabled={disabled}
            autoCapitalize='none'
            autoCorrect='off'
            autoComplete='off'
            className='min-w-0 flex-1 self-stretch'
            role='combobox'
            aria-expanded={showResults && results.length > 0}
            aria-controls='artist-search-results'
            aria-activedescendant={
              activeResultIndex >= 0
                ? `artist-result-${activeResultIndex}`
                : undefined
            }
            aria-describedby='artist-search-status'
          />

          <div className='flex shrink-0 items-center gap-2'>
            {state === 'loading' && (
              <LoadingSpinner size='sm' tone='muted' label='Searching' />
            )}
            <PlainButton
              type='button'
              onClick={exitSearchMode}
              className='relative flex items-center justify-center size-6 rounded-full before:absolute before:left-1/2 before:top-1/2 before:size-10 before:-translate-x-1/2 before:-translate-y-1/2 text-tertiary-token hover:bg-surface-2 hover:text-secondary-token transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-0'
              aria-label='Exit Search Mode'
            >
              <X className='w-4 h-4' />
            </PlainButton>
          </div>
        </CompositeField>
      </div>

      {showResults && (
        <div className='absolute top-full right-0 left-0 z-50 mt-2 overflow-hidden rounded-xl border border-subtle bg-surface-1 shadow-popover'>
          {state === 'loading' && results.length === 0 && (
            <div className='p-3 space-y-2'>
              {ARTIST_SEARCH_LOADING_KEYS.map(key => (
                <div key={key} className='flex items-center gap-3'>
                  <div className='w-10 h-10 rounded-full skeleton' />
                  <div className='flex-1 space-y-1'>
                    <div className='h-4 w-32 rounded skeleton' />
                    <div className='h-3 w-20 rounded skeleton' />
                  </div>
                </div>
              ))}
            </div>
          )}

          {state === 'empty' && (
            <div className='p-4 text-center'>
              <p className='text-app text-secondary-token'>No artists found</p>
              <PlainButton
                type='button'
                onClick={exitSearchMode}
                className='mt-2 text-app text-accent hover:underline'
              >
                Add link manually
              </PlainButton>
            </div>
          )}

          {state === 'error' && (
            <div className='p-4 text-center'>
              <p className='text-app text-destructive'>
                {error || 'Search failed'}
              </p>
              <PlainButton
                type='button'
                onClick={exitSearchMode}
                className='mt-2 text-app text-accent hover:underline'
              >
                Add link manually
              </PlainButton>
            </div>
          )}

          {results.length > 0 && (
            <>
              <HostDrawnSelect
                visuallyHidden
                id='artist-search-results'
                size={Math.min(results.length, 5)}
                aria-label='Artist Search Results'
                value={
                  activeResultIndex >= 0 && results[activeResultIndex]
                    ? results[activeResultIndex].id
                    : ''
                }
                onChange={event => {
                  const selectedArtist = results.find(
                    artist => artist.id === event.target.value
                  );
                  if (selectedArtist) {
                    handleArtistSelect(selectedArtist);
                  }
                }}
              >
                <option value='' disabled>
                  Select an artist
                </option>
                {results.map((artist, index) => (
                  <option
                    key={artist.id}
                    id={`artist-result-${index}`}
                    value={artist.id}
                  >
                    {artist.name}
                    {artist.followers
                      ? ` — ${formatFollowers(artist.followers)}`
                      : ''}
                  </option>
                ))}
              </HostDrawnSelect>
              <div ref={resultsListRef} className='max-h-64 overflow-y-auto'>
                {results.map((artist, index) => (
                  <PlainButton
                    key={artist.id}
                    type='button'
                    tabIndex={0}
                    className={cn(
                      'flex items-center gap-3 p-3 cursor-pointer transition-colors border-0 bg-transparent w-full text-left',
                      index === activeResultIndex
                        ? 'bg-surface-2'
                        : 'hover:bg-surface-2'
                    )}
                    onClick={() => handleArtistSelect(artist)}
                    onKeyDown={event =>
                      handleActivationKeyDown(event, () =>
                        handleArtistSelect(artist)
                      )
                    }
                    onMouseEnter={() => setActiveResultIndex(index)}
                  >
                    <div className='relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-surface-3'>
                      {artist.imageUrl ? (
                        <Image
                          src={artist.imageUrl}
                          alt={artist.name}
                          fill
                          sizes='40px'
                          className='object-cover'
                          unoptimized
                        />
                      ) : (
                        <div className='w-full h-full flex items-center justify-center'>
                          <SocialIcon
                            platform='spotify'
                            className='h-5 w-5 text-tertiary-token'
                          />
                        </div>
                      )}
                    </div>

                    <div className='flex-1 min-w-0'>
                      <div className='truncate font-caption text-primary-token'>
                        {artist.name}
                      </div>
                      {artist.followers && (
                        <div className='text-app text-tertiary-token'>
                          {formatFollowers(artist.followers)}
                        </div>
                      )}
                    </div>

                    {artist.verified && (
                      <div className='shrink-0 text-accent'>
                        <svg
                          className='w-4 h-4'
                          viewBox='0 0 20 20'
                          fill='currentColor'
                          aria-hidden='true'
                        >
                          <path
                            fillRule='evenodd'
                            d='M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 0 0-1.414 1.414l2 2a1 1 0 001.414 0l4-4z'
                            clipRule='evenodd'
                          />
                        </svg>
                      </div>
                    )}
                  </PlainButton>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div id='artist-search-status' className='sr-only' aria-live='polite'>
        {state === 'loading' && 'Searching...'}
        {state === 'empty' && 'No artists found'}
        {state === 'error' && (error || 'Search failed')}
        {state === 'success' &&
          `${results.length} artists found. Use arrow keys to navigate.`}
      </div>
    </div>
  );
}
