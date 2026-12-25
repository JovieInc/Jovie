import 'server-only';

import { and, sql as drizzleSql, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { LibraryItemKind } from '@/app/app/(shell)/library/library-data';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import { libraryAssetShareSettings } from '@/lib/db/schema/library-asset-share';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  DEFAULT_LIBRARY_ASSET_VISIBILITY,
  deriveLibraryAssetShareSlug,
  type LibraryAssetShareViewModel,
  type LibraryAssetVisibility,
  toLibraryAssetShareViewModel,
} from './asset-share';
import { generateLibraryAssetShareToken } from './asset-share/token';

export interface LibraryAssetShareEnsureInput {
  readonly creatorProfileId: string;
  readonly assetId: string;
  readonly itemKind: LibraryItemKind;
  readonly title: string;
  readonly artistHandle: string;
  readonly smartLinkPath?: string;
}

export async function ownsLibraryShareRelease(
  creatorProfileId: string,
  assetId: string
): Promise<boolean> {
  if (!z.uuid().safeParse(assetId).success) return false;
  const [owned] = await db
    .select({ id: discogReleases.id })
    .from(discogReleases)
    .where(
      and(
        eq(discogReleases.creatorProfileId, creatorProfileId),
        eq(discogReleases.id, assetId)
      )
    )
    .limit(1);
  return Boolean(owned);
}

async function loadArtistHandle(
  creatorProfileId: string
): Promise<string | null> {
  const [profile] = await db
    .select({
      handle: creatorProfiles.usernameNormalized,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, creatorProfileId))
    .limit(1);

  return profile?.handle?.trim() || null;
}

function rowToViewModel(
  row: typeof libraryAssetShareSettings.$inferSelect,
  artistHandle: string,
  smartLinkPath?: string,
  itemKind?: LibraryItemKind
): LibraryAssetShareViewModel {
  return toLibraryAssetShareViewModel({
    assetId: row.assetId,
    visibility: row.visibility,
    shareSlug: row.shareSlug,
    accessToken: row.accessToken,
    artistHandle,
    itemKind: itemKind ?? (row.itemKind as LibraryItemKind),
    smartLinkPath,
    tokenRevokedAt: row.tokenRevokedAt,
  });
}

export async function getLibraryAssetShareMapForProfile(
  creatorProfileId: string,
  artistHandle: string
): Promise<ReadonlyMap<string, LibraryAssetShareViewModel>> {
  const rows = await selectShareRows().where(
    eq(libraryAssetShareSettings.creatorProfileId, creatorProfileId)
  );
  const merch = rows
    .filter(({ row }) => row.itemKind === 'merch')
    .map(({ row }) => row.assetId);
  const open = merch.length
    ? await (await import('./merch-access.server')).openMerchIds(
        artistHandle,
        merch
      )
    : new Set<string>();
  return new Map(
    rows.map(({ row, slug }) => [
      row.assetId,
      {
        ...rowToViewModel(
          row,
          artistHandle,
          slug ? '/' + artistHandle + '/' + slug : undefined
        ),
        ...(row.itemKind === 'merch'
          ? { openToEveryone: open.has(row.assetId) }
          : {}),
      },
    ])
  );
}

function selectShareRows() {
  return db
    .select({ row: libraryAssetShareSettings, slug: discogReleases.slug })
    .from(libraryAssetShareSettings)
    .leftJoin(
      discogReleases,
      and(
        eq(libraryAssetShareSettings.itemKind, 'release'),
        eq(
          discogReleases.creatorProfileId,
          libraryAssetShareSettings.creatorProfileId
        ),
        eq(
          libraryAssetShareSettings.assetId,
          drizzleSql`${discogReleases.id}::text`
        ),
        isNull(discogReleases.deletedAt)
      )
    );
}

// A slug is a routing alias, never proof of ownership of another item's token.
async function findExistingShareRow(input: LibraryAssetShareEnsureInput) {
  const [byAsset] = await db
    .select()
    .from(libraryAssetShareSettings)
    .where(
      and(
        eq(libraryAssetShareSettings.creatorProfileId, input.creatorProfileId),
        eq(libraryAssetShareSettings.assetId, input.assetId)
      )
    )
    .limit(1);

  return byAsset ?? null;
}

export async function ensureLibraryAssetShareSettings(
  input: LibraryAssetShareEnsureInput
): Promise<LibraryAssetShareViewModel> {
  const slug = deriveLibraryAssetShareSlug(input);
  let row = await findExistingShareRow(input);
  for (let attempt = 0; !row && attempt < 3; attempt++) {
    const [created] = await db
      .insert(libraryAssetShareSettings)
      .values({
        creatorProfileId: input.creatorProfileId,
        assetId: input.assetId,
        itemKind: input.itemKind,
        visibility: DEFAULT_LIBRARY_ASSET_VISIBILITY,
        shareSlug: attempt === 0 ? slug : slug + '-' + crypto.randomUUID(),
        accessToken: generateLibraryAssetShareToken(),
      })
      .onConflictDoNothing()
      .returning();
    row = created ?? (await findExistingShareRow(input));
  }
  if (!row || row.itemKind !== input.itemKind)
    throw new Error('Failed to ensure library asset share settings');
  return rowToViewModel(
    row,
    input.artistHandle,
    input.smartLinkPath,
    input.itemKind
  );
}

export async function updateLibraryAssetShareVisibility(input: {
  readonly creatorProfileId: string;
  readonly assetId: string;
  readonly visibility: LibraryAssetVisibility;
  readonly artistHandle: string;
  readonly itemKind: LibraryItemKind;
  readonly title: string;
  readonly smartLinkPath?: string;
}): Promise<LibraryAssetShareViewModel> {
  await ensureLibraryAssetShareSettings({
    creatorProfileId: input.creatorProfileId,
    assetId: input.assetId,
    itemKind: input.itemKind,
    title: input.title,
    artistHandle: input.artistHandle,
    smartLinkPath: input.smartLinkPath,
  });

  const [updated] = await db
    .update(libraryAssetShareSettings)
    .set({
      visibility: input.visibility,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(libraryAssetShareSettings.creatorProfileId, input.creatorProfileId),
        eq(libraryAssetShareSettings.assetId, input.assetId)
      )
    )
    .returning();

  if (!updated) {
    throw new Error('Failed to update library asset share visibility');
  }

  return rowToViewModel(
    updated,
    input.artistHandle,
    input.smartLinkPath,
    input.itemKind
  );
}

export async function revokeLibraryAssetShareToken(input: {
  readonly creatorProfileId: string;
  readonly assetId: string;
  readonly artistHandle: string;
  readonly itemKind: LibraryItemKind;
  readonly title: string;
  readonly smartLinkPath?: string;
}): Promise<LibraryAssetShareViewModel> {
  await ensureLibraryAssetShareSettings({
    creatorProfileId: input.creatorProfileId,
    assetId: input.assetId,
    itemKind: input.itemKind,
    title: input.title,
    artistHandle: input.artistHandle,
    smartLinkPath: input.smartLinkPath,
  });

  const [updated] = await db
    .update(libraryAssetShareSettings)
    .set({
      accessToken: generateLibraryAssetShareToken(),
      // Rotate and revoke the legacy /a/ grant in the same write. A new
      // token must never revive an address the artist just reset.
      ...(input.itemKind === 'release' || input.itemKind === 'merch'
        ? { visibility: 'private' as const }
        : {}),
      tokenRevokedAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(libraryAssetShareSettings.creatorProfileId, input.creatorProfileId),
        eq(libraryAssetShareSettings.assetId, input.assetId)
      )
    )
    .returning();

  if (!updated) {
    throw new Error('Failed to revoke library asset share token');
  }

  return rowToViewModel(
    updated,
    input.artistHandle,
    input.smartLinkPath,
    input.itemKind
  );
}

export async function getLibraryAssetShareForAsset(input: {
  readonly creatorProfileId: string;
  readonly assetId: string;
  readonly artistHandle: string;
}): Promise<LibraryAssetShareViewModel | null> {
  const [result] = await selectShareRows()
    .where(
      and(
        eq(libraryAssetShareSettings.creatorProfileId, input.creatorProfileId),
        eq(libraryAssetShareSettings.assetId, input.assetId)
      )
    )
    .limit(1);

  if (!result) return null;

  return rowToViewModel(
    result.row,
    input.artistHandle,
    result.slug ? `/${input.artistHandle}/${result.slug}` : undefined
  );
}

export async function resolveLibraryAssetShareByToken(
  accessToken: string
): Promise<{
  readonly settings: typeof libraryAssetShareSettings.$inferSelect;
  readonly artistHandle: string;
} | null> {
  const [row] = await db
    .select({
      settings: libraryAssetShareSettings,
      artistHandle: creatorProfiles.usernameNormalized,
    })
    .from(libraryAssetShareSettings)
    .innerJoin(
      creatorProfiles,
      eq(libraryAssetShareSettings.creatorProfileId, creatorProfiles.id)
    )
    .where(
      and(
        eq(libraryAssetShareSettings.accessToken, accessToken),
        isNull(libraryAssetShareSettings.tokenRevokedAt)
      )
    )
    .limit(1);

  if (!row?.settings || !row.artistHandle) return null;

  return {
    settings: row.settings,
    artistHandle: row.artistHandle,
  };
}

export async function resolveLibraryAssetShareByPublicSlug(input: {
  readonly artistHandle: string;
  readonly shareSlug: string;
  /**
   * When true (default), only public share rows resolve — private rows 404
   * at the call site so they can render an alerts opt-in instead (JOV-3682).
   */
  readonly publicOnly?: boolean;
}): Promise<{
  readonly settings: typeof libraryAssetShareSettings.$inferSelect;
  readonly artistHandle: string;
} | null> {
  const normalizedHandle = input.artistHandle.trim().toLowerCase();
  const publicOnly = input.publicOnly !== false;

  const filters = [
    eq(creatorProfiles.usernameNormalized, normalizedHandle),
    eq(libraryAssetShareSettings.shareSlug, input.shareSlug),
  ];
  if (publicOnly) {
    filters.push(eq(libraryAssetShareSettings.visibility, 'public'));
  }

  const [row] = await db
    .select({
      settings: libraryAssetShareSettings,
      artistHandle: creatorProfiles.usernameNormalized,
    })
    .from(libraryAssetShareSettings)
    .innerJoin(
      creatorProfiles,
      eq(libraryAssetShareSettings.creatorProfileId, creatorProfiles.id)
    )
    .where(and(...filters))
    .limit(1);

  if (!row?.settings || !row.artistHandle) return null;

  return {
    settings: row.settings,
    artistHandle: row.artistHandle,
  };
}

export async function loadArtistHandleForProfile(
  creatorProfileId: string
): Promise<string | null> {
  return loadArtistHandle(creatorProfileId);
}
