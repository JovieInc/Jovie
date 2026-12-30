'use client';

import { Button, CompositeField, HostDrawnInput } from '@jovie/ui';
import Image from 'next/image';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { track } from '@/lib/analytics';
import { trackSetupOnce } from '@/lib/analytics/signup-funnel-client';
import type { SpotifyArtistResult } from '@/lib/contracts/api';
import { assessArtistPickerMatch } from '@/lib/onboarding/artist-picker-match';
import { ONBOARDING_FUNNEL_EVENTS } from '@/lib/onboarding/funnel-events';
import { formatCompactCount } from '@/lib/onboarding/tool-artifact-format';
import { useArtistSearchQuery } from '@/lib/queries/useArtistSearchQuery';
import { extractSpotifyArtistId } from '@/lib/spotify/artist-id';
import { cn } from '@/lib/utils';
import { OnboardingStepHeading } from './OnboardingStepFrame';
import { ONBOARDING_LOOKUP } from './onboardingChatTransport.request';
import {
  getArtistSearchFailureCopy,
  selectionFromSpotifyResult,
} from './onboardingToolArtifactHelpers';
import type { OnboardingArtistSelection } from './onboardingToolArtifactTypes';

export const WHO_STEP_LABEL = 'Who are you?';
export const WHO_STEP_DETAIL = 'The name on your music';
export const WHO_STEP_SCRATCH_LABEL = 'Not listed? Start from scratch';
/** A search still running after this long says so instead of spinning. */
export const WHO_STEP_SLOW_AFTER_MS = 2500;
/** The search API takes 60 characters; a pasted Spotify link can be longer. */
const SEARCH_MAX_CHARS = 60;
const INPUT_MAX_CHARS = 120;
const LONG_QUERY_CHARS = 22;

export interface OnboardingWhoStepProps {
  readonly initialQuery?: string;
  /** A send is in flight: the page stays, choices wait. */
  readonly disabled?: boolean;
  readonly onSelectArtist: (artist: OnboardingArtistSelection) => void;
  readonly onStartFromScratch: (name: string) => void;
  /** A pasted Spotify artist link goes to the server as typed, unparsed here. */
  readonly onSubmitLink: (url: string) => void;
  /** Security check shown before the first send needs it. */
  readonly verification?: ReactNode;
  /** A failed send, with its own retry. */
  readonly recovery?: ReactNode;
}

/** A pasted open.spotify.com artist link, never a bare 22-character name. */
function readSpotifyArtistLink(value: string): string | null {
  if (!/open\.spotify\.com\//i.test(value)) return null;
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return extractSpotifyArtistId(candidate) ? candidate : null;
}

function describeRow(artist: SpotifyArtistResult): string | null {
  if (artist.isClaimedByCurrentUser) return 'Your page';
  const followers = formatCompactCount(artist.followers);
  const audience = followers ? `${followers} followers` : null;
  if (artist.isClaimed) {
    return audience ? `Already on Jovie · ${audience}` : 'Already on Jovie';
  }
  return audience;
}

function ArtistPhoto({
  imageUrl,
  name,
}: Readonly<{ imageUrl?: string; name: string }>) {
  const initial = name.trim().charAt(0).toUpperCase();
  return (
    <span className='relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 text-xs font-medium text-secondary-token'>
      {imageUrl ? (
        <Image
          src={imageUrl}
          alt=''
          width={44}
          height={44}
          className='h-full w-full object-cover'
          unoptimized
        />
      ) : (
        <span aria-hidden='true'>{initial}</span>
      )}
    </span>
  );
}

/**
 * Step 1 of /start (JOV-17962): the question is the headline and the visitor
 * types their name under it. Live Spotify matches sit underneath; Return takes
 * the highlighted one. Choosing sends the same server-confirmed selection the old
 * chat picker sent, so every rule behind it is unchanged.
 */
export function OnboardingWhoStep({
  initialQuery = '',
  disabled = false,
  onSelectArtist,
  onStartFromScratch,
  onSubmitLink,
  verification,
  recovery,
}: OnboardingWhoStepProps) {
  const headingId = useId();
  const detailId = useId();
  const listId = useId();
  const statusId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(initialQuery.slice(0, INPUT_MAX_CHARS));
  const [activeIndex, setActiveIndex] = useState(0);
  const [slow, setSlow] = useState(false);
  const chosenRef = useRef(false);
  useEffect(() => {
    track(ONBOARDING_FUNNEL_EVENTS.ONBOARDING_STARTED, {
      surface: 'start_chat',
    });
  }, []);
  const artistSearch = useArtistSearchQuery({
    lookupPolicy: ONBOARDING_LOOKUP,
    debounceMs: 200,
    limit: 5,
    minQueryLength: 1,
  });
  const { search, searchImmediate, clear } = artistSearch;
  const pastedLink = readSpotifyArtistLink(query.trim());
  const trimmed = pastedLink ? '' : query.trim().slice(0, SEARCH_MAX_CHARS);

  useEffect(() => {
    if (trimmed.length === 0) {
      clear();
      return;
    }
    search(trimmed);
  }, [clear, search, trimmed]);

  // The step is this one field, so typing works the moment it opens.
  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    // A paste into the server-rendered field predates React's onChange.
    // Adopt it before a re-render restores the initial query.
    // Keep a pre-hydration edit or an existing picker query ahead of the
    // homepage handoff. Artist names must never be interpreted as handles.
    const artist = new URLSearchParams(window.location.search).get(
      'artist_name'
    );
    setQuery(field.value || artist?.trim().slice(0, SEARCH_MAX_CHARS) || '');
    if (window.location.hash === '#start-from-scratch') {
      document.getElementById('start-from-scratch')?.focus();
      return;
    }
    field.focus({ preventScroll: true });
  }, []);

  const isSearching =
    trimmed.length > 0 &&
    (trimmed !== artistSearch.query.trim() ||
      artistSearch.state === 'loading' ||
      artistSearch.isPending);

  useEffect(() => {
    if (!isSearching) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), WHO_STEP_SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [isSearching]);

  const assessment = assessArtistPickerMatch({
    query: trimmed,
    results: trimmed ? artistSearch.results : [],
  });
  const matches = assessment.candidates.map(candidate => candidate.artist);
  const failure =
    !isSearching && artistSearch.error
      ? getArtistSearchFailureCopy(artistSearch.error)
      : null;
  const showMatches = !failure && matches.length > 0;
  const noMatch =
    trimmed.length > 0 && !isSearching && !failure && matches.length === 0;
  const boundedActive = Math.min(activeIndex, Math.max(matches.length - 1, 0));
  const activeArtist = showMatches ? matches[boundedActive] : undefined;

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmed]);

  const choose = (artist: SpotifyArtistResult | undefined) => {
    if (!artist || disabled || isSearching || chosenRef.current) return;
    chosenRef.current = true;
    onSelectArtist(selectionFromSpotifyResult(artist));
  };

  useEffect(() => {
    if (!disabled) chosenRef.current = false;
  }, [disabled]);

  const submitLink = () => {
    if (!pastedLink || disabled || chosenRef.current) return;
    chosenRef.current = true;
    onSubmitLink(pastedLink);
  };

  const startPage = () => {
    if (disabled || chosenRef.current) return;
    trackSetupOnce({
      step: 'onboarding_started',
      reason:
        isSearching && slow
          ? 'lookup_slow'
          : failure
            ? 'lookup_failed'
            : noMatch
              ? 'no_match'
              : 'not_listed',
    });
    onStartFromScratch(trimmed);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (pastedLink) submitLink();
      else if (noMatch) startPage();
      else choose(activeArtist);
      return;
    }
    if (!showMatches) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((boundedActive + 1) % matches.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((boundedActive - 1 + matches.length) % matches.length);
    }
  };

  const statusText = pastedLink
    ? 'Spotify link ready. Return uses it.'
    : isSearching
      ? slow
        ? 'Still looking on Spotify.'
        : 'Searching Spotify.'
      : failure
        ? `${failure.title}. ${failure.body}`
        : noMatch
          ? 'No one by that name on Spotify.'
          : showMatches
            ? `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}. Return picks ${matches[boundedActive]?.name ?? 'the first'}.`
            : '';

  return (
    <div
      className='mx-auto flex w-full max-w-xl flex-col items-center px-5 pb-8 text-center'
      data-testid='onboarding-who-step'
      data-onboarding-step='who'
      data-search-state={
        pastedLink
          ? 'link'
          : isSearching
            ? slow
              ? 'slow'
              : 'loading'
            : failure
              ? 'error'
              : noMatch
                ? 'empty'
                : showMatches
                  ? 'matches'
                  : 'idle'
      }
    >
      <OnboardingStepHeading
        id={headingId}
        detailId={detailId}
        title={WHO_STEP_LABEL}
        detail={WHO_STEP_DETAIL}
      />
      <div
        className={cn(
          'system-b-onboarding-who-input w-full',
          (pastedLink || query.length > LONG_QUERY_CHARS) && 'text-base'
        )}
      >
        <CompositeField shape='md'>
          <HostDrawnInput
            ref={fieldRef}
            aria-labelledby={headingId}
            type='text'
            dir='auto'
            role='combobox'
            aria-autocomplete='list'
            aria-expanded={showMatches}
            aria-controls={listId}
            aria-describedby={`${detailId} ${statusId}`}
            aria-activedescendant={
              activeArtist ? `${listId}-${activeArtist.id}` : undefined
            }
            data-onboarding-who-input
            value={query}
            maxLength={INPUT_MAX_CHARS}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            autoComplete='off'
            autoCapitalize='words'
            spellCheck={false}
            placeholder='Your artist name'
            className='w-full min-w-0'
          />
        </CompositeField>
      </div>

      <div className='system-b-onboarding-who-results flex w-full flex-col items-center'>
        <p
          id={statusId}
          role='status'
          aria-live='polite'
          className={cn(
            'min-h-5 text-xs leading-5 text-tertiary-token',
            (showMatches || noMatch) && 'sr-only'
          )}
          data-testid='onboarding-who-status'
        >
          {statusText}
        </p>

        <div
          id={listId}
          role='listbox'
          aria-label='Spotify Matches'
          className={cn(
            'w-full max-w-80 space-y-1 text-left',
            !showMatches && 'hidden'
          )}
          data-testid='onboarding-who-matches'
          aria-busy={isSearching || undefined}
        >
          {matches.map((artist, index) => {
            const active = index === boundedActive;
            const meta = describeRow(artist);
            return (
              <div
                key={artist.id}
                tabIndex={-1}
                id={`${listId}-${artist.id}`}
                role='option'
                aria-selected={active}
                aria-disabled={disabled || isSearching || undefined}
                data-testid='onboarding-who-match'
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={event => event.preventDefault()}
                onClick={() => choose(artist)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    choose(artist);
                  }
                }}
                className={cn(
                  'flex min-h-16 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition-colors duration-fast motion-reduce:transition-none',
                  active ? 'bg-surface-1' : 'bg-transparent',
                  (disabled || isSearching) && 'cursor-default opacity-60'
                )}
              >
                <ArtistPhoto imageUrl={artist.imageUrl} name={artist.name} />
                <span className='min-w-0 flex-1'>
                  <span
                    dir='auto'
                    className='block truncate text-sm leading-5 text-primary-token'
                  >
                    {artist.name}
                  </span>
                  {meta ? (
                    <span className='block truncate text-xs leading-5 tabular-nums text-tertiary-token'>
                      {meta}
                    </span>
                  ) : null}
                </span>
                {active ? (
                  <span
                    aria-hidden='true'
                    className='shrink-0 text-xs text-tertiary-token'
                  >
                    Return
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>

        {noMatch ? (
          <Button
            type='button'
            variant='secondary'
            className='w-full max-w-80'
            disabled={disabled}
            onClick={startPage}
          >
            <span className='flex min-h-16 w-full min-w-0 items-center gap-3 text-left'>
              <span className='min-w-0 flex-1'>
                <span dir='auto' className='block truncate text-sm'>
                  {trimmed}
                </span>
                <span className='block text-xs text-secondary-token'>
                  You’re new here. Start your page
                </span>
              </span>
              <span aria-hidden='true' className='text-xs text-tertiary-token'>
                Return
              </span>
            </span>
          </Button>
        ) : null}

        {pastedLink ? (
          <Button
            type='button'
            className='mt-3'
            disabled={disabled}
            onClick={submitLink}
            data-testid='onboarding-who-use-link'
          >
            Continue
          </Button>
        ) : null}

        {failure ? (
          <Button
            type='button'
            variant='secondary'
            size='sm'
            className='mt-3'
            disabled={disabled}
            onClick={() => searchImmediate(trimmed)}
          >
            Try Again
          </Button>
        ) : null}

        {verification ? (
          <div className='mt-6 w-full'>{verification}</div>
        ) : null}
        {recovery ? (
          <div className='mt-6 w-full text-left'>{recovery}</div>
        ) : null}
      </div>

      <Button
        type='button'
        variant='ghost'
        size='sm'
        className='shrink-0'
        onClick={startPage}
        disabled={disabled}
        id='start-from-scratch'
        data-testid='onboarding-who-scratch'
      >
        {WHO_STEP_SCRATCH_LABEL}
      </Button>
    </div>
  );
}
