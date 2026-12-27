'use client';

import '@/styles/system-b-app.css';
import type { UIMessage } from 'ai';
import dynamic from 'next/dynamic';
import { OnboardingLiveStep } from '@/components/features/onboarding/OnboardingLiveStep';
import { OnboardingSessionBoundary } from '@/components/features/onboarding/OnboardingSessionBoundary';
import { OnboardingShell } from '@/components/features/onboarding/OnboardingShell';
import { JovieAuthValuesProvider } from '@/hooks/useJovieAuth';
import { DEMO_UPGRADE_PREVIEW } from '@/lib/billing/upgrade-preview';

// Only the waitlist states show these, so the other states don't download them.
const WaitlistSpotifySearch = dynamic(() =>
  import('@/components/features/waitlist/WaitlistSpotifySearch').then(
    module => module.WaitlistSpotifySearch
  )
);
const WaitlistSuccessView = dynamic(() =>
  import('@/components/features/waitlist/WaitlistSuccessView').then(
    module => module.WaitlistSuccessView
  )
);

const FIXTURE_ARTIST_ID = '0VjIjW4GlUZAMYd2vXMi3b';

/** Step 2's turn: a confirmed artist with a real-shaped catalog. */
const MUSIC_STEP_MESSAGES: UIMessage[] = [
  {
    id: 'fixture-pick',
    role: 'user',
    parts: [{ type: 'text', text: 'I’m Alex Rivers' }],
    metadata: { spotifyArtistId: FIXTURE_ARTIST_ID },
  },
  {
    id: 'fixture-confirmed',
    role: 'assistant',
    parts: [
      {
        type: 'tool-confirmSpotifyArtist',
        toolCallId: 'fixture-confirm',
        state: 'output-available',
        input: { spotifyArtistId: FIXTURE_ARTIST_ID },
        output: {
          action: 'spotify_artist_confirmed',
          spotifyArtistId: FIXTURE_ARTIST_ID,
          artist: {
            id: FIXTURE_ARTIST_ID,
            name: 'Alex Rivers',
            url: `https://open.spotify.com/artist/${FIXTURE_ARTIST_ID}`,
            imageUrl: null,
            followers: 12300,
            popularity: 40,
            genres: [],
          },
          catalog: {
            total: 12,
            firstReleaseYear: 2019,
            releases: [1, 2, 3, 4, 5].map(index => ({
              id: `fixture-release-${index}`,
              title: `Release ${index}`,
              releaseType: 'single',
              releaseDate: `${2027 - index}-01-01`,
              artworkUrl: `https://i.scdn.co/image/render-cover-${index}`,
              spotifyUrl: `https://open.spotify.com/album/${index}`,
            })),
          },
        },
      },
    ],
  },
];

/** Step 3's turn: no artist, and the server's first suggestion. */
const ADDRESS_STEP_MESSAGES: UIMessage[] = [
  {
    id: 'fixture-skip',
    role: 'user',
    parts: [{ type: 'text', text: 'Continue Without Spotify' }],
    metadata: { onboardingEvent: 'artist_none_of_these' },
  },
  {
    id: 'fixture-suggested',
    role: 'assistant',
    parts: [
      {
        type: 'tool-checkHandle',
        toolCallId: 'fixture-check',
        state: 'output-available',
        input: { handle: 'alexrivers' },
        output: { action: 'check_handle', handle: 'alexrivers' },
      },
    ],
  },
];

const STEP_MESSAGES: Readonly<Record<string, UIMessage[]>> = {
  music: MUSIC_STEP_MESSAGES,
  address: ADDRESS_STEP_MESSAGES,
};

export function OnboardingRenderFixture({
  surfaceId,
}: Readonly<{ surfaceId: string }>) {
  const state = surfaceId.replace('onboarding-', '');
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
  if (state === 'live') {
    return (
      <div data-testid={surfaceId}>
        <OnboardingLiveStep
          preview={DEMO_UPGRADE_PREVIEW}
          live
          doneHref='#done'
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
      ) : (
        <OnboardingShell
          sessionLabel='render-fixture'
          initialMessages={STEP_MESSAGES[state] ?? messages}
          entryProfile={{
            status: 'claimable',
            handle: 'alexrivers',
            displayName: 'Alex Rivers',
            avatarUrl: null,
            spotifyId: FIXTURE_ARTIST_ID,
            spotifyUrl: `https://open.spotify.com/artist/${FIXTURE_ARTIST_ID}`,
            genres: [],
            socialLinks: [],
            linkPlatforms: ['spotify'],
            linkCount: 1,
          }}
        />
      )}
    </div>
  );
}
