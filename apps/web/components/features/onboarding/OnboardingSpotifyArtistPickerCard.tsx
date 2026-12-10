'use client';

import { Button, HostDrawnInput } from '@jovie/ui';
import { AlertCircle, ArrowRight, AtSign, Loader2, Search } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useId, useState } from 'react';
import {
  CONTINUE_WITHOUT_SPOTIFY_COPY,
  NONE_OF_THESE_CTA_LABEL,
  type SpotifySkipActionLabel,
} from '@/lib/chat/onboarding-script/widget-events';
import type { SpotifyArtistResult } from '@/lib/contracts/api';
import {
  assessArtistPickerMatch,
  formatArtistPickerDifferentiator,
} from '@/lib/onboarding/artist-picker-match';
import {
  getDisplaySpotifyFollowers,
  normalizeArtistMetrics,
} from '@/lib/onboarding/canonical-metrics';
import { formatCompactCount } from '@/lib/onboarding/tool-artifact-format';
import { useArtistSearchQuery } from '@/lib/queries/useArtistSearchQuery';
import { cn } from '@/lib/utils';
import { OnboardingToolField } from './OnboardingToolField';
import { StatusShell } from './OnboardingToolStatusCards';
import {
  getArtistSearchFailureCopy,
  selectionFromSpotifyResult,
} from './onboardingToolArtifactHelpers';
import {
  type ArtistPickerOutput,
  isFailed,
  isRunning,
  type OnboardingArtistSelection,
  type ToolArtifactProps,
} from './onboardingToolArtifactTypes';

function formatFollowers(count: number | null | undefined): string | null {
  const compact = formatCompactCount(count);
  return compact ? `${compact} followers` : null;
}

function ArtistAvatar({
  imageUrl,
  name,
  size = 'md',
}: {
  readonly imageUrl?: string | null;
  readonly name: string;
  readonly size?: 'sm' | 'md';
}) {
  const dimension = size === 'sm' ? 32 : 42;
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part.charAt(0))
    .join('')
    .toUpperCase();

  if (imageUrl) {
    return (
      <div
        className={cn(
          'relative shrink-0 overflow-hidden rounded-full border border-subtle bg-surface-0',
          size === 'sm' ? 'h-8 w-8' : 'h-11 w-11'
        )}
      >
        <Image
          src={imageUrl}
          alt=''
          width={dimension}
          height={dimension}
          className='h-full w-full object-cover'
          unoptimized
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full border border-subtle bg-surface-0 text-2xs font-semibold text-secondary-token',
        size === 'sm' ? 'h-8 w-8' : 'h-11 w-11'
      )}
      aria-hidden
    >
      {initials || <AtSign className='h-4 w-4' />}
    </div>
  );
}

function OnboardingArtistProposal({
  artist,
  disabled,
  onConfirm,
  onNotMe,
  onSkip,
}: {
  readonly artist: SpotifyArtistResult | null;
  readonly disabled: boolean;
  readonly onConfirm: (artist: SpotifyArtistResult) => void;
  readonly onNotMe: () => void;
  readonly onSkip?: (actionLabel: SpotifySkipActionLabel) => void;
}) {
  const followers = artist
    ? formatFollowers(
        getDisplaySpotifyFollowers(
          normalizeArtistMetrics(
            { followers: artist.followers },
            { source: 'spotify_search' }
          )
        )
      )
    : null;

  return (
    <div
      className='min-h-40 w-full py-1'
      data-testid='onboarding-artist-picker'
      data-mode='proposal'
    >
      <p className='text-sm font-semibold leading-5 tracking-tight text-primary-token'>
        {artist ? 'Is This You?' : 'Finding Your Artist'}
      </p>
      {artist ? (
        <div
          className='mt-3 flex items-center gap-3'
          data-testid='onboarding-artist-proposal'
        >
          <ArtistAvatar imageUrl={artist.imageUrl} name={artist.name} />
          <span className='min-w-0 flex-1'>
            <span className='block truncate text-sm font-medium leading-5 text-primary-token'>
              {artist.name}
            </span>
            {followers ? (
              <span className='block truncate text-xs leading-5 tabular-nums text-secondary-token'>
                {followers}
              </span>
            ) : null}
          </span>
        </div>
      ) : (
        <div
          className='mt-3 flex h-10 items-center gap-2 text-xs text-secondary-token'
          role='status'
        >
          <Loader2 className='h-3.5 w-3.5 animate-spin motion-reduce:animate-none' />
          Searching Spotify
        </div>
      )}
      <div className='mt-3 flex flex-wrap items-center gap-2'>
        <Button
          type='button'
          data-testid='onboarding-artist-confirm'
          disabled={disabled || !artist}
          onClick={() => {
            if (artist) onConfirm(artist);
          }}
        >
          That&apos;s Me
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          data-testid='onboarding-artist-not-me'
          disabled={disabled}
          onClick={onNotMe}
        >
          {artist ? 'Not Me' : 'Search by Name'}
        </Button>
        {!artist && onSkip ? (
          <Button
            type='button'
            variant='ghost'
            disabled={disabled}
            onClick={() => onSkip(CONTINUE_WITHOUT_SPOTIFY_COPY)}
          >
            {CONTINUE_WITHOUT_SPOTIFY_COPY}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function ArtistResultRow({
  artist,
  query,
  disabled,
  selected,
  onSelect,
}: {
  readonly artist: SpotifyArtistResult;
  readonly query: string;
  readonly disabled: boolean;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  // Followers + Exact name / Similar cue — never Spotify popularity (JOV-7823).
  const meta = formatArtistPickerDifferentiator(artist, query);

  return (
    <Button
      type='button'
      onClick={onSelect}
      disabled={disabled}
      variant={selected ? 'secondary' : 'ghost'}
      className='w-full justify-start [&>span]:w-full'
    >
      <span className='flex w-full items-center gap-3'>
        <span className='flex shrink-0'>
          <ArtistAvatar
            imageUrl={artist.imageUrl}
            name={artist.name}
            size='sm'
          />
        </span>
        <span className='min-w-0 flex-1 text-left'>
          <span className='block truncate text-app font-medium leading-5 text-primary-token'>
            {artist.name}
          </span>
          {meta ? (
            <span className='block truncate text-xs leading-5 text-tertiary-token'>
              {meta}
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1 text-xs font-medium',
            selected ? 'text-success' : 'text-secondary-token'
          )}
        >
          {selected ? 'Selected' : 'Use'}
          <ArrowRight className='h-3.5 w-3.5' aria-hidden />
        </span>
      </span>
    </Button>
  );
}

export function OnboardingSpotifyArtistPickerCard({
  state,
  output,
  inputQuery,
  disabled = false,
  onSelectArtist,
  onNoneOfThese,
}: ToolArtifactProps & {
  readonly output?: ArtistPickerOutput | null;
  readonly inputQuery?: string | null;
  readonly disabled?: boolean;
  readonly onSelectArtist: (artist: OnboardingArtistSelection) => void;
  readonly onNoneOfThese?: (actionLabel: SpotifySkipActionLabel) => void;
}) {
  const initialQuery = output?.query ?? inputQuery ?? '';
  const fieldId = useId();
  const [query, setQuery] = useState(initialQuery);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Proposal first; list behind Not Me. Weak/lookalike tops skip (JOV-7823).
  const [browsing, setBrowsing] = useState(false);
  const [rejectedIds, setRejectedIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const artistSearch = useArtistSearchQuery({
    debounceMs: 250,
    limit: 5,
    minQueryLength: 1,
  });
  const { search, searchImmediate, clear } = artistSearch;

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 1) {
      clear();
      return;
    }
    search(trimmed);
  }, [clear, query, search]);

  if (isFailed(state)) {
    return (
      <StatusShell
        icon={<AlertCircle className='h-3.5 w-3.5' />}
        title='Spotify search did not load'
        body='Type the artist name or Spotify URL in chat and I can keep going.'
        tone='error'
      />
    );
  }

  if (isRunning(state) && !output) {
    return (
      <StatusShell
        icon={
          <Loader2 className='h-3.5 w-3.5 animate-spin motion-reduce:animate-none' />
        }
        title='Looking for the right Spotify artist'
        body={initialQuery ? `Searching "${initialQuery}".` : undefined}
      />
    );
  }

  if (selectedId !== null) return null;

  const hasQuery = query.trim().length > 0;
  const rawResults = hasQuery ? artistSearch.results : [];
  // Hold prior-query rows until the debounce observes this keystroke.
  const isSearching =
    selectedId === null &&
    hasQuery &&
    (query.trim() !== artistSearch.query.trim() ||
      artistSearch.state === 'loading' ||
      artistSearch.isPending);
  const selectArtist = (artist: SpotifyArtistResult) => {
    if (disabled || isSearching || artistSearch.error) return;
    setSelectedId(artist.id);
    onSelectArtist(selectionFromSpotifyResult(artist));
  };
  const matchAssessment = assessArtistPickerMatch({
    query,
    results: rawResults,
    rejectedIds,
  });
  // Name-matched rows only (ONB-66). Pending search keeps prior rows disabled.
  const matchedResults = matchAssessment.candidates.map(
    candidate => candidate.artist
  );
  const skipActionLabel =
    !isSearching && matchedResults.length > 0
      ? NONE_OF_THESE_CTA_LABEL
      : CONTINUE_WITHOUT_SPOTIFY_COPY;
  const results = isSearching ? rawResults : matchedResults;
  const hasExactNameMatch = matchAssessment.candidates.some(
    candidate => candidate.exactName
  );
  const proposal =
    matchAssessment.decision === 'propose' ? matchAssessment.proposal : null;
  const forceDisambiguate =
    !isSearching &&
    hasQuery &&
    !artistSearch.error &&
    results.length > 0 &&
    matchAssessment.decision === 'disambiguate';
  // Hold proposal while prefilled query resolves; never propose a weak top.
  const proposing =
    !browsing &&
    !forceDisambiguate &&
    hasQuery &&
    !artistSearch.error &&
    (isSearching || proposal !== null);

  if (proposing) {
    return (
      <OnboardingArtistProposal
        artist={isSearching ? null : proposal}
        disabled={disabled}
        onConfirm={selectArtist}
        onSkip={onNoneOfThese}
        onNotMe={() => {
          if (proposal) {
            setRejectedIds(prev => new Set([...prev, proposal.id]));
          }
          setBrowsing(true);
        }}
      />
    );
  }

  return (
    <div
      className='min-h-40 w-full py-1'
      data-testid='onboarding-artist-picker'
      data-mode='disambiguate'
      data-match-reason={forceDisambiguate ? matchAssessment.reason : undefined}
    >
      <div className='min-w-0 px-0.5'>
        <p className='text-sm font-semibold leading-5 tracking-tight text-primary-token'>
          Choose Your Artist
        </p>
        <p className='mt-1 min-h-5 text-xs leading-5 text-secondary-token'>
          {forceDisambiguate
            ? hasExactNameMatch
              ? 'Check the name and photo before choosing a match.'
              : 'Similar names only. Check the photo before choosing.'
            : 'Search by artist name as it appears on Spotify.'}
        </p>
      </div>

      <OnboardingToolField density='picker' htmlFor={fieldId}>
        <Search className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />
        <span className='sr-only'>Search Spotify artists</span>
        <HostDrawnInput
          id={fieldId}
          value={query}
          onChange={event => {
            setBrowsing(true);
            setQuery(event.target.value);
          }}
          placeholder='Search Spotify artists'
          autoComplete='off'
          spellCheck={false}
          className='min-w-0 flex-1'
          disabled={disabled}
        />
      </OnboardingToolField>

      <div className='relative mt-3 min-h-40'>
        <div role='status'>
          {isSearching ? (
            <div className='absolute inset-0 flex items-start gap-2 px-2 py-3 text-xs text-secondary-token'>
              <Loader2 className='h-3.5 w-3.5 animate-spin motion-reduce:animate-none' />
              Searching Spotify
            </div>
          ) : null}
        </div>

        {!isSearching && artistSearch.error ? (
          <div
            className='flex items-start gap-2 rounded-lg bg-surface-0 px-2.5 py-2.5 text-xs leading-5 text-secondary-token'
            role='alert'
          >
            <AlertCircle className='mt-0.5 h-3.5 w-3.5 shrink-0 text-warning' />
            <span className='min-w-0 flex-1'>
              <span className='block font-medium text-primary-token'>
                {getArtistSearchFailureCopy(artistSearch.error).title}
              </span>
              <span className='mt-0.5 block'>
                {getArtistSearchFailureCopy(artistSearch.error).body}
              </span>
            </span>
            {hasQuery ? (
              <Button
                type='button'
                variant='secondary'
                size='sm'
                onClick={() => searchImmediate(query.trim())}
                disabled={disabled}
                className='shrink-0'
              >
                Retry
              </Button>
            ) : null}
          </div>
        ) : null}

        {!isSearching && !artistSearch.error && matchedResults.length === 0 ? (
          <div className='px-2 py-3 text-xs leading-5 text-secondary-token'>
            {hasQuery
              ? 'No exact match yet. Try the artist name from Spotify.'
              : 'Start with the artist name as it appears on Spotify.'}
          </div>
        ) : null}

        {!artistSearch.error ? (
          <div
            className={cn('space-y-2', isSearching && 'invisible')}
            aria-hidden={isSearching || undefined}
          >
            {results.map(artist => (
              <ArtistResultRow
                key={artist.id}
                artist={artist}
                query={query}
                disabled={disabled || isSearching || selectedId !== null}
                selected={selectedId === artist.id}
                onSelect={() => selectArtist(artist)}
              />
            ))}
          </div>
        ) : null}
      </div>

      {onNoneOfThese ? (
        <Button
          type='button'
          variant='ghost'
          onClick={() => {
            if (disabled) return;
            onNoneOfThese(skipActionLabel);
          }}
          disabled={disabled || selectedId !== null}
          className='w-full'
          data-testid='onboarding-artist-none-of-these'
        >
          {skipActionLabel}
        </Button>
      ) : null}
    </div>
  );
}
