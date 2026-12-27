import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSelect, mockDb } = vi.hoisted(() => {
  const mockSelect = vi.fn();
  return { mockSelect, mockDb: { select: mockSelect } };
});

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/constants/domains', () => ({
  getProfileUrl: (handle: string) => `https://jov.ie/${handle}`,
}));

import { executePresenceBuildStep } from './execute-step';

function chainSelect(result: unknown) {
  const terminal = {
    limit: vi.fn().mockResolvedValue(result),
    then: (resolve: (value: unknown) => unknown) => resolve(result),
  };
  const fromChain = {
    innerJoin: vi.fn(() => fromChain),
    where: vi.fn(() => terminal),
    limit: vi.fn().mockResolvedValue(result),
  };
  return { from: vi.fn(() => fromChain) };
}

const emptyProfile = {
  id: 'p1',
  username: 'ada',
  isPublic: true,
  displayName: null as string | null,
  bio: null,
  avatarUrl: null,
  spotifyId: null,
  spotifyUrl: null,
};

describe('executePresenceBuildStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('drafts a welcome post only from real profile fields', async () => {
    mockSelect
      .mockReturnValueOnce(
        chainSelect([{ ...emptyProfile, displayName: 'Ada' }])
      )
      .mockReturnValueOnce(chainSelect([{ value: 2 }]));

    const artifact = await executePresenceBuildStep('draft_welcome_post', 'p1');
    expect(artifact.empty).toBeFalsy();
    expect(artifact.draftText).toBe(
      'All my music is in one place now: jov.ie/ada'
    );
  });

  it('returns an empty smart-link artifact when handle is missing', async () => {
    mockSelect.mockReturnValueOnce(
      chainSelect([{ ...emptyProfile, username: '' }])
    );
    const artifact = await executePresenceBuildStep(
      'generate_smart_link',
      'p1'
    );
    expect(artifact.empty).toBe(true);
    expect(artifact.href).toBeUndefined();
  });

  it('does not invent research facts when the profile has no sources', async () => {
    mockSelect
      .mockReturnValueOnce(chainSelect([emptyProfile]))
      .mockReturnValueOnce(chainSelect([]))
      .mockReturnValueOnce(chainSelect([]));

    const artifact = await executePresenceBuildStep('research_artist', 'p1');
    expect(artifact.empty).toBe(true);
    expect(artifact.facts).toEqual([]);
  });

  it('surfaces the truthful Library onboarding object without sending', async () => {
    mockSelect
      .mockReturnValueOnce(
        chainSelect([
          { kind: 'repair', status: 'open' },
          { kind: 'collision', status: 'open' },
          { kind: 'placement_opportunity', status: 'drafted' },
        ])
      )
      .mockReturnValueOnce(
        chainSelect([
          { evidenceClass: 'observed' },
          { evidenceClass: 'claimed' },
        ])
      )
      .mockReturnValueOnce(chainSelect([]));

    const artifact = await executePresenceBuildStep(
      'surface_library_opportunities',
      'p1'
    );

    expect(artifact.facts).toEqual([
      { label: 'Listings to fix', value: '1' },
      { label: 'Listings that may not be yours', value: '1' },
      { label: 'Places to pitch', value: '1' },
      { label: 'Credits found', value: '1' },
    ]);
    expect(artifact.summary).toContain('Nothing was sent');
  });

  it.each(['generate_smart_link', 'draft_welcome_post'] as const)(
    '%s stays quiet while the page is private',
    async stepId => {
      mockSelect.mockReturnValueOnce(
        chainSelect([{ ...emptyProfile, isPublic: false }])
      );
      const artifact = await executePresenceBuildStep(stepId, 'p1');
      expect(artifact.empty).toBe(true);
      expect(artifact.href ?? artifact.draftText).toBeUndefined();
    }
  );

  it('is empty when there is nothing to look at', async () => {
    mockSelect
      .mockReturnValueOnce(chainSelect([]))
      .mockReturnValueOnce(chainSelect([]))
      .mockReturnValueOnce(chainSelect([]));

    const artifact = await executePresenceBuildStep(
      'surface_library_opportunities',
      'p1'
    );
    expect(artifact).toMatchObject({ empty: true, facts: [] });
  });

  it('names the services it matched, each once, and never an address', async () => {
    mockSelect
      .mockReturnValueOnce(
        chainSelect([
          {
            ...emptyProfile,
            displayName: 'Ada',
            spotifyUrl: 'https://open.spotify.com/artist/1',
          },
        ])
      )
      .mockReturnValueOnce(
        chainSelect([
          { providerId: 'spotify', status: 'confirmed' },
          { providerId: 'apple_music', status: 'auto_confirmed' },
          { providerId: 'deezer', status: 'suggested' },
        ])
      )
      .mockReturnValueOnce(
        chainSelect([{ platform: 'spotify' }, { platform: 'instagram' }])
      );

    const artifact = await executePresenceBuildStep('research_artist', 'p1');
    expect(artifact.facts).toEqual([
      { label: 'Listen on', value: 'Spotify, Apple Music' },
      { label: 'Follow on', value: 'Instagram' },
    ]);
  });
});
