import { convertToModelMessages, type UIMessage } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildArtistBioDraft } from '@/lib/ai/artist-bio-writer';
import { fetchMobileArtistContext } from '@/lib/mobile/chat/artist-context';
import { buildPitchInput } from '@/lib/services/pitch/build-pitch-input';
import {
  buildPitchDraftUserPrompt,
  buildPitchTrimPrompt,
  buildUserPrompt,
} from '@/lib/services/pitch/prompts';
import { resolvePitchDestination } from '@/lib/services/pitch/targets';
import { buildGroundingFacts } from './grounding-guard';
import { buildPostSelectionWritingBrief } from './post-selection-writing-brief';
import { executeChatTurn } from './run';
import { buildSystemPrompt } from './system-prompt';
import { createCheckCanvasStatusTool } from './tools/canvas-status';
import {
  buildConfirmSpotifyArtistOutput,
  buildOnboardingTools,
  createOnboardingTurnState,
  echoConfirmedArtist,
} from './tools/onboarding-tool-impls';
import type { ReleaseContext } from './types';

const select = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: { select } }));
vi.mock('@/lib/analytics/authorized-read', () => ({
  readAuthorizedProfileViews: async () => 342,
}));
vi.mock('@/lib/onboarding/catalog-preview.server', () => ({
  fetchOnboardingCatalogPreview: async () => null,
}));
vi.mock('@/lib/spotify', () => ({
  getSpotifyArtist: async (id: string) => ({
    id,
    name: artist.displayName,
    followers: { total: artist.spotifyFollowers },
    popularity: artist.spotifyPopularity,
  }),
  buildSpotifyArtistUrl: (id: string) =>
    `https://open.spotify.com/artist/${id}`,
}));
vi.mock('ai', async importOriginal => ({
  ...(await importOriginal<typeof import('ai')>()),
  streamText: vi.fn(() => ({})),
}));
vi.mock('@ai-sdk/gateway', () => ({
  createGateway: () => () => ({}),
  gateway: vi.fn(),
}));

const artist = {
  displayName: 'Synthetic Orchard',
  username: 'synthetic-orchard',
  bio: 'A duo from Reno.',
  genres: ['folk'],
  spotifyFollowers: 7_654_321,
  spotifyPopularity: 93,
  profileViews: 342,
  hasSocialLinks: false,
  hasMusicLinks: false,
  tippingStats: {
    tipClicks: 0,
    tipsSubmitted: 0,
    totalReceivedCents: 0,
    monthReceivedCents: 0,
  },
};
const release: ReleaseContext = {
  id: 'release',
  title: 'Synthetic Sunrise',
  releaseType: 'single',
  releaseDate: null,
  artworkUrl: null,
  spotifyPopularity: 87,
  totalTracks: 1,
  canvasStatus: 'not_set',
  metadata: null,
};

function expectSafe(value: unknown) {
  const json = JSON.stringify(value);
  expect
    .soft(json)
    .not.toMatch(
      /7[,\s.]?654[,\s.]?321|7\.7M|\b(?:93|87)\b|spotify\.followers|spotify_followers_/i
    );
}

function rows(data: unknown[]) {
  const limit = async () => data;
  const query = {
    from: () => query,
    innerJoin: () => query,
    leftJoin: () => query,
    where: () =>
      Object.assign(Promise.resolve(data), {
        limit,
        orderBy: () => ({ limit }),
      }),
  };
  select.mockReturnValueOnce(query);
}

describe('Spotify metrics stay on the UI side of model inputs', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-01T00:00:00.000Z');
  });
  afterEach(() => {
    vi.useRealTimers();
    select.mockReset();
  });

  it('keeps Jovie views in web chat', () => {
    const prompt = buildSystemPrompt(artist, [release]);
    expect(prompt).toContain('342');
    expectSafe(prompt);
  });

  it('keeps mobile chat grounded without forwarding provider numbers', async () => {
    rows([{ ...artist, spotifyId: 'SyntheticArtist0000001' }]);
    rows([]);
    rows([]);
    rows([]);
    const context = await fetchMobileArtistContext({
      userId: 'user',
      profileId: 'profile',
    });
    if (!context) throw new Error('missing mobile context');
    expect(context.displayName).toBe(artist.displayName);
    expect(buildGroundingFacts(context, [], []).spotifyConnected).toBe(true);
    expect(buildSystemPrompt(context, [])).toContain('**Spotify:** Connected');
    expectSafe([context, buildSystemPrompt(context, [release])]);
  });

  it('keeps saved bio facts without recycling old Jovie-generated Spotify copy', () => {
    const bio = `${artist.bio} With 7,654,321 Spotify followers, Synthetic Orchard has moved beyond discovery and into consistent demand.`;
    const saved = { ...artist, bio };
    const prompt = buildSystemPrompt(saved, []);
    const draft = buildArtistBioDraft({
      ...saved,
      existingBio: bio,
      artistName: saved.displayName,
      spotifyUrl: null,
      appleMusicUrl: null,
      releaseCount: 0,
      notableReleases: [],
    });
    expect(prompt).toContain('Reno');
    expect(draft.draft).toContain('Reno');
    expectSafe([prompt, draft]);
  });

  it('uses supplied facts for bio copy and supporting evidence', () => {
    const output = buildArtistBioDraft({
      ...artist,
      artistName: artist.displayName,
      existingBio: artist.bio,
      spotifyUrl: null,
      appleMusicUrl: null,
      releaseCount: 1,
      notableReleases: [release.title],
    });
    expect(output.draft).toContain('Reno');
    expectSafe(output);
  });

  it('excludes provider numbers at pitch loading and in both prompt formats', async () => {
    rows([release]);
    rows([artist]);
    rows([{ url: 'https://open.spotify.com/track/synthetic' }]);
    rows([]);
    const loaded = await buildPitchInput('profile', release.id);
    expect(loaded.release.spotifyUrl).toBe(
      'https://open.spotify.com/track/synthetic'
    );
    const destination = resolvePitchDestination({ target: 'playlist' });
    if (!destination) throw new Error('missing pitch destination');
    const input = {
      ...loaded,
      artist: {
        ...loaded.artist,
        ...artist,
        bio: `${artist.bio} With 7,654,321 Spotify followers, the duo has moved beyond discovery.`,
      },
    };
    for (const value of [
      loaded,
      buildUserPrompt(input),
      buildPitchDraftUserPrompt({ input, destination }),
    ]) {
      expect(JSON.stringify(value)).toContain(artist.displayName);
      expectSafe(value);
    }
  });

  it('keeps a pitch retry from repeating metrics in the prior draft', () => {
    const prior = `${artist.bio} We have 7,654,321 Spotify followers. Spotify popularity: 93.`;
    const retry = buildPitchTrimPrompt('Use the supplied facts.', prior, 50);
    expect(retry).toContain(artist.bio);
    expect(retry).toContain(`It is ${prior.length} characters`);
    expectSafe(retry);
  });

  it('keeps canvas status, not release popularity', async () => {
    const tool = createCheckCanvasStatusTool('profile', [release]);
    const output = await tool.execute?.(
      { includeAll: true },
      { toolCallId: 'canvas', messages: [], context: {} }
    );
    expect(output).toMatchObject({ releases: [{ title: release.title }] });
    expectSafe(output);
  });

  it.each(['selection', 'echo', 'brief', 'history', 'schema'])(
    'protects onboarding %s without changing the card',
    async mode => {
      const state = createOnboardingTurnState({
        sessionId: 'test',
        turnCount: 2,
      });
      const selection = await buildConfirmSpotifyArtistOutput(
        'SyntheticArtist0000001',
        state
      );
      const tools = buildOnboardingTools(state);
      const output = mode === 'echo' ? echoConfirmedArtist(state) : selection;
      expect(output).toMatchObject({
        artist: {
          followers: artist.spotifyFollowers,
          popularity: artist.spotifyPopularity,
        },
        metrics: { spotifyFollowers: artist.spotifyFollowers },
      });
      if (mode === 'schema') {
        expect(tools.confirmSpotifyArtist.description).not.toMatch(
          /followers|popularity/i
        );
        return;
      }
      if (mode === 'brief') {
        const brief = buildPostSelectionWritingBrief({
          state,
          selection,
          disclosureAuthority: 'public_enrichment_only',
          now: selection.metrics?.updatedAt,
        });
        expect(brief.status).toBe('available');
        expectSafe(brief);
        return;
      }
      const message: UIMessage = {
        id: 'confirmation',
        role: 'assistant',
        parts: [
          {
            type: 'tool-confirmSpotifyArtist',
            toolCallId: 'artist',
            state: 'output-available',
            input: {},
            output,
          },
        ],
      };
      const messages =
        mode === 'history'
          ? (
              await executeChatTurn({
                mode: 'onboarding',
                tools,
                artistContext: null,
                releases: [],
                uiMessages: [
                  message,
                  {
                    id: 'saved',
                    role: 'assistant',
                    parts: [
                      {
                        type: 'dynamic-tool',
                        toolName: 'writeWorldClassBio',
                        toolCallId: 'bio',
                        state: 'output-available',
                        input: {},
                        output: {
                          draft: 'With 7,654,321 Spotify followers',
                          releaseContext: [release],
                        },
                      },
                      {
                        type: 'tool-checkCanvasStatus',
                        toolCallId: 'canvas',
                        state: 'output-available',
                        input: {},
                        output: { releases: [release] },
                      },
                      {
                        type: 'text',
                        text: 'Found Synthetic Orchard on Spotify: 7.7M followers. Confirm the handle.',
                      },
                    ],
                  },
                ],
                resolvedProfileId: null,
                resolvedConversationId: null,
                userId: null,
                userPlan: 'free',
                insightsEnabled: false,
                forceLightModel: true,
                requestId: 'test',
                signal: new AbortController().signal,
                planLimits: {
                  booleans: { aiCanUseTools: true },
                  limits: { aiWeeklyMessageLimit: 20 },
                } as Parameters<typeof executeChatTurn>[0]['planLimits'],
              })
            ).modelMessages
          : await convertToModelMessages([message], { tools });
      expect(JSON.stringify(messages)).toContain('spotify_artist_confirmed');
      expectSafe(messages);
      expect(selection.artist?.metrics.spotifyFollowers).toBe(
        artist.spotifyFollowers
      );
    }
  );
});
