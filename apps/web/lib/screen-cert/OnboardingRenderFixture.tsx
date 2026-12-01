'use client';

import '@/styles/system-b-app.css';
import type { UIMessage } from 'ai';
import { OnboardingSessionBoundary } from '@/components/features/onboarding/OnboardingSessionBoundary';
import { OnboardingShell } from '@/components/features/onboarding/OnboardingShell';
import { WaitlistIntakeChat } from '@/components/features/waitlist/WaitlistIntakeChat';
import { WaitlistSpotifySearch } from '@/components/features/waitlist/WaitlistSpotifySearch';
import { WaitlistSuccessView } from '@/components/features/waitlist/WaitlistSuccessView';
import { JovieAuthValuesProvider } from '@/hooks/useJovieAuth';
import { ONBOARDING_CONFIRMED_PROFILE_MESSAGES } from './onboarding-confirmed-profile';

export function OnboardingRenderFixture({
  surfaceId,
}: Readonly<{ surfaceId: string }>) {
  const state = surfaceId.replace('onboarding-', '');
  if (state === 'intake-retry') {
    return (
      <div data-testid={surfaceId}>
        <WaitlistIntakeChat userEmail='artist@example.com' />
      </div>
    );
  }
  if (state === 'waitlist-artist-search') {
    return (
      <div className='mx-auto max-w-md px-4 py-10' data-testid={surfaceId}>
        <WaitlistSpotifySearch
          spotifyUrl=''
          onUrlChange={() => undefined}
          onArtistNameChange={() => undefined}
          fieldErrors={{}}
          isSubmitting={false}
          isHydrating={false}
          setInputRef={() => undefined}
        />
      </div>
    );
  }
  if (state === 'waitlist-reserved') {
    return (
      <div className='min-h-dvh' data-testid={surfaceId}>
        <WaitlistSuccessView
          outcome='pending'
          reservedHandle='alexrivers'
          email='artist@example.com'
        />
      </div>
    );
  }
  const messages: UIMessage[] = [
    {
      id: 'fixture-user',
      role: 'user',
      parts: [{ type: 'text', text: 'music' }],
    },
    {
      id: 'fixture-assistant',
      role: 'assistant',
      parts: [
        {
          type: 'text',
          // Pin the shipped get_artist:v5 seed for this presentation fixture.
          text: 'Search Spotify for the act, then pick the matching row.',
        },
        {
          type: 'tool-searchSpotifyArtist',
          toolCallId: 'fixture-picker',
          state: 'output-available',
          input: { query: '' },
          output: { action: 'open_artist_picker', query: null },
        },
      ],
    },
  ];
  return (
    <div className='flex h-dvh flex-col' data-testid={surfaceId}>
      {state === 'recovery' ? (
        <JovieAuthValuesProvider>
          <OnboardingSessionBoundary sessionLabel='render-fixture' isSignedIn />
        </JovieAuthValuesProvider>
      ) : state === 'restored' ? (
        <OnboardingShell
          sessionLabel='render-fixture'
          initialMessages={ONBOARDING_CONFIRMED_PROFILE_MESSAGES}
        />
      ) : (
        <OnboardingShell
          sessionLabel='render-fixture'
          initialMessages={messages}
        />
      )}
    </div>
  );
}
