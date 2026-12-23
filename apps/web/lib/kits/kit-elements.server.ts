import 'server-only';

import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { type DbOrTransaction, db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  keptShots,
  kitElements,
  kitElementVersions,
  kitPins,
} from '@/lib/db/schema/kit-library';
import type { LibraryJsonPayload } from '@/lib/db/schema/library-content-graph';
import { assetVersions } from '@/lib/db/schema/library-version-stacks';
import {
  buildCanonManifest,
  type KitCanonicalRef,
  type KitElementManifest,
  kitElementManifestSchema,
  kitManifestSha256,
  serializeKitManifest,
} from './element-manifest';
import {
  elementTypeForPurpose,
  type KitElementType,
  type KitImportPurpose,
  suggestKitImportPurpose,
} from './import-purpose';
import {
  ensureStack,
  KitLibraryError,
  type ManifestWriter,
  nextStackVersion,
  requireOwnedKit,
} from './kit-library.server';

/**
 * Kit elements (JOV-17677): auto-tagged imports, one-tap retag and
 * make-canon. Each locked version is one immutable manifest file appended to
 * the element's version stack, mirrored in \`kit_element_versions\`.
 */

async function appendElementVersion(
  tx: DbOrTransaction,
  input: {
    profileId: string;
    actorUserId: string;
    manifest: KitElementManifest;
    stored: { storageKey: string; storageUrl: string };
    serialized: string;
    sha256: string;
    sourceKeptShotId: string | null;
  }
) {
  const stackId = await ensureStack(
    tx,
    input.profileId,
    'kit_element',
    input.manifest.element.id
  );
  const [asset] = await tx
    .insert(assetVersions)
    .values({
      creatorProfileId: input.profileId,
      stackId,
      versionNumber: await nextStackVersion(tx, stackId),
      role: 'document',
      origin:
        input.manifest.provenance.origin === 'imported'
          ? 'reference'
          : 'generated',
      checksumSha256: input.sha256,
      storageKey: input.stored.storageKey,
      storageUrl: input.stored.storageUrl,
      fileName: `${input.manifest.element.id}-v${input.manifest.element.version}.json`,
      mimeType: 'application/json',
      sizeBytes: Buffer.byteLength(input.serialized),
      licenseEvidence: {
        kitElementVersion: input.manifest.element.version,
        source: input.manifest.provenance.origin,
      },
      authorUserId: input.actorUserId,
    })
    .returning({ id: assetVersions.id });
  if (!asset) throw new Error('Element version insert returned no row');
  await tx.insert(kitElementVersions).values({
    assetVersionId: asset.id,
    creatorProfileId: input.profileId,
    elementId: input.manifest.element.id,
    stackId,
    versionNumber: input.manifest.element.version,
    manifest: JSON.parse(input.serialized) as LibraryJsonPayload,
    manifestSha256: input.sha256,
    sourceKeptShotId: input.sourceKeptShotId,
    lockedAt: new Date(input.manifest.lockedAt),
    lockedBy: input.actorUserId,
  });
  return asset.id;
}

async function pin(
  tx: DbOrTransaction,
  input: {
    profileId: string;
    actorUserId: string;
    kitId: string;
    elementId: string;
    versionId: string;
  }
) {
  await tx
    .insert(kitPins)
    .values({
      creatorProfileId: input.profileId,
      kitId: input.kitId,
      elementId: input.elementId,
      elementVersionId: input.versionId,
      pinnedBy: input.actorUserId,
    })
    .onConflictDoUpdate({
      target: [kitPins.kitId, kitPins.elementId],
      set: {
        elementVersionId: input.versionId,
        pinnedBy: input.actorUserId,
        pinnedAt: new Date(),
      },
    });
}

/**
 * Drag-in or generated reference: creates the element with an auto purpose
 * tag and a locked v1 whose canonical reference is the imported image, and
 * pins it into the kit.
 */
export async function importKitElement(
  input: {
    profileId: string;
    actorUserId: string;
    kitId: string;
    name: string;
    fileName?: string | null;
    caption?: string | null;
    generationRole?: KitElementType | null;
    spec?: string;
    ref: KitCanonicalRef;
    source: 'imported' | 'generated';
    now?: Date;
  },
  writeManifest: ManifestWriter
) {
  const suggestion = suggestKitImportPurpose(input);
  const elementId = randomUUID();
  const name = input.name.trim().slice(0, 80);
  const manifest = kitElementManifestSchema.parse({
    element: {
      id: elementId,
      kind: input.generationRole ?? elementTypeForPurpose(suggestion.purpose),
      version: 1,
      name,
      spec: input.spec?.trim() || name,
      refs: [input.ref],
      campaignEligible: true,
      source: null,
    },
    lockedAt: (input.now ?? new Date()).toISOString(),
    provenance: {
      origin: input.source,
      originAssetId: null,
      keptShotId: null,
      crop: null,
    },
  });
  const serialized = serializeKitManifest(manifest);
  const sha256 = kitManifestSha256(serialized);
  const stored = await writeManifest({
    profileId: input.profileId,
    elementId,
    version: 1,
    sha256,
    body: serialized,
  });

  return runAtomicDbOperation(
    async tx => {
      await requireOwnedKit(tx, input.profileId, input.kitId);
      await tx.insert(kitElements).values({
        id: elementId,
        creatorProfileId: input.profileId,
        name: manifest.element.name,
        elementType: manifest.element.kind,
        importPurpose: suggestion.purpose,
        purposeSource: 'auto',
      });
      const versionId = await appendElementVersion(tx, {
        profileId: input.profileId,
        actorUserId: input.actorUserId,
        manifest,
        stored,
        serialized,
        sha256,
        sourceKeptShotId: null,
      });
      await pin(tx, { ...input, elementId, versionId });
      return { elementId, versionId, purpose: suggestion.purpose, suggestion };
    },
    { actorId: input.actorUserId, retry: 'serialization' }
  );
}

/** One-tap retag. The person's choice is final; auto-tagging never overrides it. */
export async function setKitElementPurpose(input: {
  profileId: string;
  actorUserId: string;
  elementId: string;
  purpose: KitImportPurpose;
}) {
  return runAtomicDbOperation(
    async tx => {
      const [element] = await tx
        .select({ elementType: kitElements.elementType })
        .from(kitElements)
        .where(
          and(
            eq(kitElements.id, input.elementId),
            eq(kitElements.creatorProfileId, input.profileId)
          )
        )
        .limit(1);
      if (!element)
        throw new KitLibraryError('element_not_found', 'Element not found');
      const elementType = elementTypeForPurpose(
        input.purpose,
        element.elementType
      );
      await tx
        .update(kitElements)
        .set({
          importPurpose: input.purpose,
          purposeSource: 'person',
          elementType,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(kitElements.id, input.elementId),
            eq(kitElements.creatorProfileId, input.profileId)
          )
        );
      return {
        elementId: input.elementId,
        purpose: input.purpose,
        elementType,
      };
    },
    { actorId: input.actorUserId, retry: 'never' }
  );
}

async function latestElementVersion(
  tx: DbOrTransaction,
  profileId: string,
  elementId: string
) {
  const [row] = await tx
    .select({
      assetVersionId: kitElementVersions.assetVersionId,
      manifest: kitElementVersions.manifest,
      versionNumber: kitElementVersions.versionNumber,
    })
    .from(kitElementVersions)
    .where(
      and(
        eq(kitElementVersions.elementId, elementId),
        eq(kitElementVersions.creatorProfileId, profileId)
      )
    )
    .orderBy(desc(kitElementVersions.versionNumber))
    .limit(1);
  return row ?? null;
}

/**
 * Make canon: promote a kept shot (or a crop of it, stored by the caller as
 * `ref`) to the next locked version of an element, and pin it in the kit.
 */
export async function makeCanon(
  input: {
    profileId: string;
    actorUserId: string;
    keptShotId: string;
    elementId: string;
    ref: KitCanonicalRef;
    crop: { x: number; y: number; w: number; h: number } | null;
    now?: Date;
  },
  writeManifest: ManifestWriter
) {
  const [current, kept] = await Promise.all([
    latestElementVersion(db, input.profileId, input.elementId),
    db
      .select({
        id: keptShots.id,
        kitId: keptShots.kitId,
        assetVersionId: keptShots.assetVersionId,
      })
      .from(keptShots)
      .where(
        and(
          eq(keptShots.id, input.keptShotId),
          eq(keptShots.creatorProfileId, input.profileId)
        )
      )
      .limit(1)
      .then(rows => rows[0] ?? null),
  ]);
  if (!current)
    throw new KitLibraryError(
      'element_unlocked',
      'This element has no locked version yet'
    );
  if (!kept)
    throw new KitLibraryError('kept_shot_not_found', 'Kept shot not found');

  const manifest = buildCanonManifest({
    current: kitElementManifestSchema.parse(current.manifest),
    keptShotId: kept.id,
    keptAssetVersionId: kept.assetVersionId,
    ref: input.ref,
    crop: input.crop,
    lockedAt: input.now ?? new Date(),
  });
  const serialized = serializeKitManifest(manifest);
  const sha256 = kitManifestSha256(serialized);
  const stored = await writeManifest({
    profileId: input.profileId,
    elementId: input.elementId,
    version: manifest.element.version,
    sha256,
    body: serialized,
  });

  return runAtomicDbOperation(
    async tx => {
      const latest = await latestElementVersion(
        tx,
        input.profileId,
        input.elementId
      );
      if (latest?.versionNumber !== current.versionNumber) {
        throw new KitLibraryError(
          'element_version_invalid',
          'This element changed. Reload and try again'
        );
      }
      const versionId = await appendElementVersion(tx, {
        profileId: input.profileId,
        actorUserId: input.actorUserId,
        manifest,
        stored,
        serialized,
        sha256,
        sourceKeptShotId: kept.id,
      });
      await pin(tx, {
        profileId: input.profileId,
        actorUserId: input.actorUserId,
        kitId: kept.kitId,
        elementId: input.elementId,
        versionId,
      });
      return {
        elementId: input.elementId,
        versionId,
        version: manifest.element.version,
      };
    },
    { actorId: input.actorUserId, retry: 'serialization' }
  );
}
