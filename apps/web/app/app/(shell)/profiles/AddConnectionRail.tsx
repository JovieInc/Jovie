'use client';

import { Button, Input } from '@jovie/ui';
import { Link2, Plus } from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { defineEntityRail, EntityRail } from '@/components/molecules/drawer';
import { cn } from '@/lib/utils';
import { buildConnectionFlowActions } from './connection-actions';
import {
  type ConnectionIntakeCandidate,
  classifyConnectionInput,
} from './connection-input';
import { describeSuggestionCount } from './connection-suggestion-helpers';
import type { ProfilesWorkspaceData } from './data';

export type { ConnectionIntakeCandidate } from './connection-input';

type AddConnectionView = 'home' | 'profile';

const addConnection = defineEntityRail<{
  title: string;
  artist: string;
  content: ReactNode;
  actions: ReturnType<typeof buildConnectionFlowActions>;
}>()(({ title, artist, content, actions }) => ({
  identity: { title, who: artist, picture: <Plus /> },
  actions,
  nextStep: 'continue',
  tabs: [
    {
      id: 'details',
      label: 'Details',
      sections: [{ kind: 'custom', content }],
    },
  ],
}));

export function AddConnectionRail({
  data,
  suggestedCount,
  suggestionsLoading,
  onClose,
  onCandidatePreview,
  onReviewCandidate,
  onReviewSuggestions,
}: Readonly<{
  data: ProfilesWorkspaceData;
  suggestedCount: number | null;
  suggestionsLoading: boolean;
  onClose: () => void;
  onCandidatePreview: (candidate: ConnectionIntakeCandidate | null) => void;
  onReviewCandidate: (candidate: ConnectionIntakeCandidate) => void;
  onReviewSuggestions: () => void;
}>) {
  const [view, setView] = useState<AddConnectionView>('home');
  const [profileUrl, setProfileUrl] = useState('');
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
  const existingPlatforms = useMemo(
    () => data.rows.map(row => row.platform),
    [data.rows]
  );
  const intake = useMemo(
    () =>
      classifyConnectionInput(profileUrl, existingPlatforms, data.artist.name),
    [data.artist.name, existingPlatforms, profileUrl]
  );
  useEffect(() => {
    onCandidatePreview(intake.candidate);
  }, [intake.candidate, onCandidatePreview]);

  useEffect(() => {
    setActiveSuggestionIndex(index =>
      Math.min(index, Math.max(0, intake.suggestions.length - 1))
    );
  }, [intake.suggestions.length]);

  const selectSuggestion = (candidate: ConnectionIntakeCandidate) => {
    setProfileUrl(candidate.url);
    setActiveSuggestionIndex(0);
  };

  const handleProfileKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (intake.suggestions.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveSuggestionIndex(index =>
        index < intake.suggestions.length - 1 ? index + 1 : 0
      );
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveSuggestionIndex(index =>
        index > 0 ? index - 1 : intake.suggestions.length - 1
      );
      return;
    }
    if (event.key === 'Enter') {
      const suggestion = intake.suggestions[activeSuggestionIndex];
      if (!suggestion) return;
      event.preventDefault();
      selectSuggestion(suggestion);
    }
  };

  const title =
    view === 'profile' ? 'Add Public Profile' : 'Add Profile Or Site';

  const home = view === 'home';
  const actions = home
    ? buildConnectionFlowActions({
        label: 'Add Public Profile',
        onClick: () => setView('profile'),
      })
    : buildConnectionFlowActions(
        {
          label: 'Review Profile',
          disabled: !intake.candidate,
          onClick: () => {
            if (intake.candidate) onReviewCandidate(intake.candidate);
          },
        },
        () => setView('home')
      );
  const content = home ? (
    <Button variant='ghost' onClick={onReviewSuggestions}>
      <Link2 />
      Review Suggestions
      {suggestedCount || suggestionsLoading
        ? ' · ' + describeSuggestionCount(suggestedCount, suggestionsLoading)
        : null}
    </Button>
  ) : (
    <div className='flex min-h-72 flex-1 flex-col gap-3 pb-2'>
      <Input
        aria-label='Public Profile URL'
        aria-controls={
          intake.suggestions.length > 0
            ? 'connection-intake-suggestions'
            : undefined
        }
        aria-activedescendant={
          intake.suggestions.length > 0
            ? `connection-intake-suggestion-${activeSuggestionIndex}`
            : undefined
        }
        aria-autocomplete='list'
        autoComplete='off'
        placeholder='URL, @handle, or username'
        value={profileUrl}
        onChange={event => {
          setProfileUrl(event.target.value);
          setActiveSuggestionIndex(0);
        }}
        onKeyDown={handleProfileKeyDown}
      />

      <div className='min-h-28'>
        {intake.candidate ? (
          <div className='flex items-center gap-2 rounded-lg bg-surface-1 px-2.5 py-2'>
            <span className='flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface-2 text-secondary-token'>
              <SocialIcon
                platform={intake.candidate.platformId}
                className='h-4 w-4'
              />
            </span>
            <span className='min-w-0 flex-1'>
              <span className='block truncate text-sm font-medium text-primary-token'>
                {intake.candidate.platformName}
              </span>
              <span className='block truncate text-xs text-tertiary-token'>
                {intake.candidate.url}
              </span>
            </span>
            <span className='text-2xs font-medium uppercase tracking-wide text-accent'>
              Detected
            </span>
          </div>
        ) : null}

        {intake.suggestions.length > 0 ? (
          <div
            id='connection-intake-suggestions'
            role='listbox'
            aria-label='Suggested Profile Destinations'
            className='flex flex-wrap gap-1.5 sm:flex-col sm:gap-1'
          >
            {intake.suggestions.map((suggestion, index) => (
              <button
                key={suggestion.id}
                id={`connection-intake-suggestion-${index}`}
                type='button'
                role='option'
                aria-selected={index === activeSuggestionIndex}
                onMouseEnter={() => setActiveSuggestionIndex(index)}
                onClick={() => selectSuggestion(suggestion)}
                className={cn(
                  'inline-flex min-w-0 items-center gap-2 rounded-full px-2.5 py-1.5 text-left text-xs text-secondary-token transition-colors duration-fast hover:bg-surface-2 hover:text-primary-token focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus/50 sm:w-full sm:rounded-lg sm:py-2',
                  index === activeSuggestionIndex &&
                    'bg-surface-2 text-primary-token'
                )}
              >
                <SocialIcon
                  platform={suggestion.platformId}
                  className='h-3.5 w-3.5 shrink-0'
                />
                <span className='truncate font-medium'>
                  {suggestion.platformName}
                </span>
                <span className='truncate text-tertiary-token sm:ml-auto'>
                  {suggestion.handle}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {intake.error ? (
          <p className='text-xs leading-5 text-error'>{intake.error}</p>
        ) : null}
      </div>
    </div>
  );
  return (
    <EntityRail
      isOpen
      entityType='artist-profile'
      onClose={onClose}
      data={addConnection({
        title,
        artist: data.artist.name,
        actions,
        content,
      })}
    />
  );
}
