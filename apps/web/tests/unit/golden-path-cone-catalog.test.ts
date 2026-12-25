import { neon } from '@neondatabase/serverless';
import type { Browser, Page } from '@playwright/test';
import { afterEach, expect, it, vi } from 'vitest';
import { proveClaimFreeAndOfferCone } from '../e2e/helpers/golden-path-cone';

vi.mock('@neondatabase/serverless', () => ({ neon: vi.fn() }));

afterEach(() => vi.unstubAllEnvs());

it('reads the completed catalog before checking the automatic offer', async () => {
  const origin = 'https://preview-example.vercel.app';
  vi.stubEnv('EXPECTED_VERCEL_ENVIRONMENT', 'preview');
  vi.stubEnv('EXPECTED_VERCEL_DEPLOYMENT_ORIGIN', origin);

  const ownership = {
    id: 'profile-id',
    userId: 'user-id',
    spotifyId: 'artist-id',
    displayName: 'Fixture Artist',
    handle: 'fixture-artist',
    isClaimed: true,
    isPublic: false,
    activeProfileId: 'profile-id',
    conversationUserId: 'user-id',
    conversationProfileId: 'profile-id',
    artistProfileCount: 1,
    ownerCount: 1,
    claimId: 'claim-id',
  };
  const firstRelease = {
    id: 'release-1',
    title: 'First Release',
    spotifyUrl: 'https://open.spotify.com/album/first',
  };
  const secondRelease = {
    id: 'release-2',
    title: 'Second Release',
    spotifyUrl: 'https://open.spotify.com/album/second',
  };
  let importReads = 0;
  const catalogSizes: number[] = [];
  const sql = vi.fn(
    async (query: TemplateStringsArray, ...values: string[]) => {
      const statement = query.join('?');
      if (statement.includes('FROM server_analytics_events')) {
        expect(values).toEqual([ownership.id]);
        expect(statement).toContain("event_name = 'releases_synced'");
        expect(statement).toContain("'spotify_onboarding_chat'");
        return [{ completed: ++importReads === 2 }];
      }
      if (statement.includes('FROM discog_releases')) {
        const catalog =
          importReads >= 2 ? [firstRelease, secondRelease] : [firstRelease];
        catalogSizes.push(catalog.length);
        return catalog;
      }
      return [ownership];
    }
  );
  vi.mocked(neon).mockReturnValue(sql as unknown as ReturnType<typeof neon>);

  const recordedSnapshot = new Error('Beginning the automatic offer check');
  const waitForURL = vi.fn().mockRejectedValue(recordedSnapshot);
  const goto = vi.fn().mockRejectedValue(new Error('Left the automatic offer'));
  const page = {
    url: () => origin,
    waitForURL,
    goto,
  } as unknown as Page;

  await expect(
    proveClaimFreeAndOfferCone({
      appUserId: ownership.userId,
      betterAuthUserId: 'auth-id',
      browser: {} as Browser,
      claimId: ownership.claimId,
      conversationId: 'conversation-id',
      databaseUrl: 'postgresql://localhost/example',
      email: 'fixture@example.com',
      handle: ownership.handle,
      page,
      profileId: ownership.id,
      spotifyArtistId: ownership.spotifyId,
      artistName: ownership.displayName,
      previewText: `${ownership.displayName} · ${firstRelease.title}`,
      importedReleaseTitle: firstRelease.title,
      onboardingCookies: [],
    })
  ).rejects.toThrow(recordedSnapshot);

  expect(catalogSizes).toEqual([2]);
  expect(waitForURL).toHaveBeenCalledWith(`${origin}/onboarding/checkout`, {
    timeout: 60_000,
  });
  expect(goto).not.toHaveBeenCalled();
});
