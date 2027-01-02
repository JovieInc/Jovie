// @vitest-environment node
/**
 * Outcome (JOV-18233, privacy P0): a private share stays private. A new share
 * starts private, a caller that omits the visibility flag only ever resolves
 * public rows, and a reset link stops working.
 *
 * Real Postgres (PGlite with every production migration): the artist creates
 * and changes the share through the library service, and an anonymous visitor
 * reads it through the same public lookups the /a/[handle]/[slug] page uses.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return h.db;
  },
}));

import {
  ensureLibraryAssetShareSettings,
  resolveLibraryAssetShareByPublicSlug,
  resolveLibraryAssetShareByToken,
  revokeLibraryAssetShareToken,
  updateLibraryAssetShareVisibility,
} from '@/lib/library/asset-share.server';
import {
  buildLibraryAssetSharePendingViewBySlug,
  buildLibraryAssetSharePublicViewBySlug,
  buildLibraryAssetSharePublicViewByToken,
} from '@/lib/library/asset-share-public.server';
import {
  createMigratedPglite,
  insertRow,
} from '../../../helpers/ledger-race-pglite';

let client: PGlite;
let seq = 0;

async function artistWithRelease() {
  const profileId = crypto.randomUUID();
  const releaseId = crypto.randomUUID();
  const handle = `outcomeartist${++seq}`;
  await insertRow(client, 'creator_profiles', {
    id: profileId,
    username: handle,
    username_normalized: handle,
    display_name: 'Outcome Artist',
  });
  await insertRow(client, 'discog_releases', {
    id: releaseId,
    creator_profile_id: profileId,
    title: `Unreleased ${seq}`,
    slug: `unreleased-${seq}`,
    deleted_at: null,
  });
  const share = {
    creatorProfileId: profileId,
    assetId: releaseId,
    itemKind: 'release' as const,
    title: `Unreleased ${seq}`,
    artistHandle: handle,
  };
  const created = await ensureLibraryAssetShareSettings(share);
  return { share, handle, releaseId, created };
}

async function visitorSees(handle: string, shareSlug: string) {
  const row = await resolveLibraryAssetShareByPublicSlug({
    artistHandle: handle,
    shareSlug,
  });
  const view = await buildLibraryAssetSharePublicViewBySlug({
    artistHandle: handle,
    shareSlug,
  });
  return { row, view };
}

beforeAll(async () => {
  const migrated = await createMigratedPglite();
  client = migrated.client;
  h.db = migrated.db;
}, 60_000);
afterAll(async () => {
  await client?.close();
});

describe('a private share stays private', () => {
  it('a new share is private, and an anonymous visitor cannot open it by its public address', async () => {
    const { handle, created } = await artistWithRelease();
    expect(created.visibility).toBe('private');
    const seen = await visitorSees(handle, created.shareSlug);
    expect(seen.row).toBeNull();
    expect(seen.view).toBeNull();
    const pending = await buildLibraryAssetSharePendingViewBySlug({
      artistHandle: handle,
      shareSlug: created.shareSlug,
    });
    expect(pending?.visibility).toBe('private');
  });

  it('only an explicit publicOnly:false caller (the owner-side alias check) can see a private row', async () => {
    const { handle, created } = await artistWithRelease();
    const ownerSide = await resolveLibraryAssetShareByPublicSlug({
      artistHandle: handle,
      shareSlug: created.shareSlug,
      publicOnly: false,
    });
    expect(ownerSide?.settings.visibility).toBe('private');
    const undefinedFlag = await resolveLibraryAssetShareByPublicSlug({
      artistHandle: handle,
      shareSlug: created.shareSlug,
      publicOnly: undefined,
    });
    expect(undefinedFlag).toBeNull();
  });

  it('making it public opens it to visitors; making it private again closes it', async () => {
    const { share, handle, releaseId, created } = await artistWithRelease();
    await updateLibraryAssetShareVisibility({ ...share, visibility: 'public' });
    const open = await visitorSees(handle, created.shareSlug);
    expect(open.view?.assetId).toBe(releaseId);
    expect(open.view?.visibility).toBe('public');

    await updateLibraryAssetShareVisibility({
      ...share,
      visibility: 'private',
    });
    const closed = await visitorSees(handle, created.shareSlug);
    expect(closed.row).toBeNull();
    expect(closed.view).toBeNull();
  });

  it('ensuring a share again never flips a private share public', async () => {
    const { share, handle, created } = await artistWithRelease();
    const again = await ensureLibraryAssetShareSettings(share);
    expect(again.visibility).toBe('private');
    expect((await visitorSees(handle, created.shareSlug)).view).toBeNull();
  });

  it('resetting the link makes it private and the old private link stops working', async () => {
    const { share, handle, created } = await artistWithRelease();
    await updateLibraryAssetShareVisibility({ ...share, visibility: 'public' });
    const before = await resolveLibraryAssetShareByToken(created.accessToken);
    expect(before?.settings.assetId).toBe(share.assetId);

    const reset = await revokeLibraryAssetShareToken(share);
    expect(reset.visibility).toBe('private');
    expect(reset.accessToken).not.toBe(created.accessToken);
    const oldLink = await resolveLibraryAssetShareByToken(created.accessToken);
    expect(oldLink).toBeNull();
    expect(
      await buildLibraryAssetSharePublicViewByToken(created.accessToken)
    ).toBeNull();
    expect((await visitorSees(handle, created.shareSlug)).view).toBeNull();
  });

  it('a revoked token never resolves, even for a public share', async () => {
    const { share, created } = await artistWithRelease();
    await updateLibraryAssetShareVisibility({ ...share, visibility: 'public' });
    await client.query(
      'update library_asset_share_settings set token_revoked_at = now() where access_token = $1',
      [created.accessToken]
    );
    expect(
      await resolveLibraryAssetShareByToken(created.accessToken)
    ).toBeNull();
  });
});

describe('each share keeps its own privacy and link', () => {
  it("making one share public leaves the artist's other shares private", async () => {
    const first = await artistWithRelease();
    const otherReleaseId = crypto.randomUUID();
    await insertRow(client, 'discog_releases', {
      id: otherReleaseId,
      creator_profile_id: first.share.creatorProfileId,
      title: 'Second song',
      slug: `second-${seq}`,
      deleted_at: null,
    });
    const other = await ensureLibraryAssetShareSettings({
      ...first.share,
      assetId: otherReleaseId,
      title: 'Second song',
    });
    await updateLibraryAssetShareVisibility({
      ...first.share,
      visibility: 'public',
    });
    expect(
      (await visitorSees(first.handle, first.created.shareSlug)).view
    ).not.toBeNull();
    expect((await visitorSees(first.handle, other.shareSlug)).view).toBeNull();

    await revokeLibraryAssetShareToken(first.share);
    expect(
      await resolveLibraryAssetShareByToken(other.accessToken)
    ).not.toBeNull();
  });

  it('two releases that claim the same address get separate addresses and links', async () => {
    const first = await artistWithRelease();
    const twinId = crypto.randomUUID();
    await insertRow(client, 'discog_releases', {
      id: twinId,
      creator_profile_id: first.share.creatorProfileId,
      title: first.share.title,
      slug: `twin-${seq}`,
      deleted_at: null,
    });
    // Both claim the same address (same smart-link slug): the second one must
    // get its own address and link, not the first one's.
    const smartLinkPath = `/${first.handle}/same-song-${seq}`;
    const original = await ensureLibraryAssetShareSettings({
      ...first.share,
      assetId: crypto.randomUUID(),
      smartLinkPath,
    });
    const twin = await ensureLibraryAssetShareSettings({
      ...first.share,
      assetId: twinId,
      smartLinkPath,
    });
    expect(twin.accessToken).not.toBe(original.accessToken);
    expect(twin.shareSlug).not.toBe(original.shareSlug);
    expect(
      (await resolveLibraryAssetShareByToken(twin.accessToken))?.settings
        .assetId
    ).toBe(twinId);
  });

  it('two simultaneous first shares of one release end on one row and one link', async () => {
    const first = await artistWithRelease();
    const freshId = crypto.randomUUID();
    await insertRow(client, 'discog_releases', {
      id: freshId,
      creator_profile_id: first.share.creatorProfileId,
      title: 'Race',
      slug: `race-${seq}`,
      deleted_at: null,
    });
    const input = { ...first.share, assetId: freshId, title: 'Race' };
    const [a, b] = await Promise.all([
      ensureLibraryAssetShareSettings(input),
      ensureLibraryAssetShareSettings(input),
    ]);
    expect(a.accessToken).toBe(b.accessToken);
    const { rows } = await client.query<{ n: number }>(
      'select count(*)::int as n from library_asset_share_settings where asset_id = $1',
      [freshId]
    );
    expect(rows[0].n).toBe(1);
  });

  it('asking for a share of the wrong kind fails instead of reusing the row', async () => {
    const { share } = await artistWithRelease();
    await expect(
      ensureLibraryAssetShareSettings({ ...share, itemKind: 'merch' })
    ).rejects.toThrow();
  });

  it('a valid private link opens the release; once deleted, it shows nothing', async () => {
    const { share, handle, releaseId, created } = await artistWithRelease();
    const view = await buildLibraryAssetSharePublicViewByToken(
      created.accessToken
    );
    expect(view).toMatchObject({
      assetId: releaseId,
      itemKind: 'release',
      title: share.title,
      artistHandle: handle,
      smartLinkPath: `/${handle}/unreleased-${seq}`,
      visibility: 'private',
    });
    await client.query(
      'update discog_releases set deleted_at = now() where id = $1',
      [releaseId]
    );
    expect(
      await buildLibraryAssetSharePublicViewByToken(created.accessToken)
    ).toBeNull();
    expect(
      await buildLibraryAssetSharePublicViewByToken('unknown-token')
    ).toBeNull();
  });
});

describe('a link never opens without a known artist', () => {
  it('a share whose artist handle is blank does not resolve by link', async () => {
    const { share, created } = await artistWithRelease();
    await client.query(
      "update creator_profiles set username_normalized = '' where id = $1",
      [share.creatorProfileId]
    );
    expect(
      await resolveLibraryAssetShareByToken(created.accessToken)
    ).toBeNull();
    expect(
      await buildLibraryAssetSharePublicViewByToken(created.accessToken)
    ).toBeNull();
  });
});
