'use client';

import { Button, HostDrawnInput } from '@jovie/ui';
import { AlertCircle, Loader2, Search } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import {
  CONTINUE_WITHOUT_SPOTIFY_COPY,
  NONE_OF_THESE_CTA_LABEL,
} from '@/lib/chat/onboarding-script/widget-events';
import type { SpotifyArtistResult } from '@/lib/contracts/api';
import { assessArtistPickerMatch } from '@/lib/onboarding/artist-picker-match';
import { useArtistSearchQuery } from '@/lib/queries/useArtistSearchQuery';
import { cn } from '@/lib/utils';
import {
  ArtistResultRow,
  OnboardingArtistProposal,
} from './OnboardingSpotifyArtistPickerParts';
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
  readonly onNoneOfThese?: () => void;
}) {
  const initialQuery = output?.query ?? inputQuery ?? '';
  const fieldId = useId();
  const [query, setQuery] = useState(initialQuery);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Pen R6As7U: the agent proposes its top match with one confirm; the full
  // list and search sit behind "Not Me". Low-confidence / lookalike tops skip
  // proposal and open the three to five candidate list (JOV-7823 / JOV-8051).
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

  // Keep the field prefilled when the tool re-opens with a new query from chat.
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
  // Query identity also covers the render before the debounced hook observes
  // a keystroke. Previous-query data must never become a selectable identity.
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
  // Only name-matched rows are selectable — category / popularity fillers
  // stay out of the list (ONB-66 / JOV-16243 D3). While a replacement
  // search is pending, keep the prior rows mounted (invisible + disabled)
  // so keystrokes cannot select a stale identity.
  const matchedResults = matchAssessment.candidates.map(
    candidate => candidate.artist
  );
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
  // Hold the proposal frame while the prefilled query resolves so the card
  // does not swap layouts under the reader. Never propose a weak / lookalike
  // top hit — that path mints a full draft too easily (live walk + Boardy).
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
              : 'Similar names only — check the photo before choosing.'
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
            // Typing is browsing: the proposal swap is for the agent's
            // prefilled query only, never for keystrokes in this field.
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
            onNoneOfThese();
          }}
          disabled={disabled || selectedId !== null}
          className='w-full'
          data-testid='onboarding-artist-none-of-these'
        >
          {!isSearching && matchedResults.length > 0
            ? NONE_OF_THESE_CTA_LABEL
            : CONTINUE_WITHOUT_SPOTIFY_COPY}
        </Button>
      ) : null}
    </div>
  );
}
