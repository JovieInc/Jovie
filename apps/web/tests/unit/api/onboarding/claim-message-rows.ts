/** Saved chat turns, by the decision the onboarding interview reached. */
export function waitlistDecisionMessageRows() {
  return [
    {
      toolCalls: [
        {
          schemaVersion: 2,
          toolCallId: 'social-1',
          toolName: 'proposeSocialLink',
          state: 'succeeded',
          input: {},
          output: {
            action: 'propose_social_link',
            url: 'https://instagram.com/test-creator',
          },
          uiHint: 'artifact',
        },
        {
          schemaVersion: 2,
          toolCallId: 'decision-1',
          toolName: 'proposeNextStep',
          state: 'succeeded',
          input: {},
          output: {
            action: 'propose_next_step',
            decision: { kind: 'waitlist', rationale: 'controlled', score: 30 },
          },
          uiHint: 'artifact',
        },
      ],
    },
  ];
}

export function instantAccessDecisionMessageRows() {
  return [
    {
      toolCalls: [
        {
          schemaVersion: 2,
          toolCallId: 'artist-1',
          toolName: 'confirmSpotifyArtist',
          state: 'succeeded',
          input: {},
          output: {
            action: 'spotify_artist_confirmed',
            spotifyArtistId: 'artist-1',
            artist: {
              id: 'artist-1',
              name: 'Test Creator',
              url: 'https://open.spotify.com/artist/artist-1',
              imageUrl: null,
              followers: 5000,
              popularity: 40,
              genres: [],
            },
          },
          uiHint: 'artifact',
        },
        {
          schemaVersion: 2,
          toolCallId: 'decision-1',
          toolName: 'proposeNextStep',
          state: 'succeeded',
          input: {},
          output: {
            action: 'propose_next_step',
            decision: {
              kind: 'instant_access',
              rationale: 'spotify_followers_5000',
              score: 90,
            },
          },
          uiHint: 'artifact',
        },
      ],
    },
  ];
}

export function needsMoreInfoDecisionMessageRows() {
  return [
    {
      toolCalls: [
        {
          schemaVersion: 2,
          toolCallId: 'decision-1',
          toolName: 'proposeNextStep',
          state: 'succeeded',
          input: {},
          output: {
            action: 'propose_next_step',
            decision: {
              kind: 'needs_more_info',
              rationale: 'insufficient_signal',
              score: 10,
            },
          },
          uiHint: 'artifact',
        },
      ],
    },
  ];
}

export function waitlistDecisionAfterSocialSkipRows() {
  return [
    {
      toolCalls: [
        {
          schemaVersion: 2,
          toolCallId: 'artist-1',
          toolName: 'confirmSpotifyArtist',
          state: 'succeeded',
          input: {},
          output: {
            action: 'spotify_artist_confirmed',
            spotifyArtistId: 'artist-1',
            artist: {
              id: 'artist-1',
              name: 'Test Creator',
              url: 'https://open.spotify.com/artist/artist-1',
              imageUrl: null,
              followers: 100,
              popularity: 10,
              genres: [],
            },
          },
          uiHint: 'artifact',
        },
        {
          schemaVersion: 2,
          toolCallId: 'decision-1',
          toolName: 'proposeNextStep',
          state: 'succeeded',
          input: {},
          output: {
            action: 'propose_next_step',
            decision: { kind: 'waitlist', rationale: 'controlled', score: 100 },
          },
          uiHint: 'artifact',
        },
      ],
    },
  ];
}
