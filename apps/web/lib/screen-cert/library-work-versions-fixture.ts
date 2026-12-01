import {
  buildWorkVersionStackView,
  type StoredAssetVersion,
  type WorkRef,
} from '@/lib/library/version-stacks';

/**
 * Version stack for the Work fixture's selected release, built by the same
 * read model the versions API returns. Shared by the Work render fixture and
 * the LibraryFileVersions stories. Presentation only: no request.
 */
export const LIBRARY_WORK_FIXTURE_RELEASE_ID =
  '7f3c2a10-4b6e-4d2a-9c1e-5a8b0d3f6e21';

export const LIBRARY_WORK_FIXTURE_WORK_REF: WorkRef = {
  workType: 'release',
  workId: LIBRARY_WORK_FIXTURE_RELEASE_ID,
};
const FIXTURE_MIX_V2_ID = '0b6d1c52-8e7a-4f31-a2d9-3c5e7f9a1b04';
const FIXTURE_MASTER_V3_ID = 'c4e8a2f6-1d3b-4a5c-8e7f-9b0a2c4d6e83';

function fixtureVersion(
  version: Pick<
    StoredAssetVersion,
    'id' | 'versionNumber' | 'role' | 'fileName' | 'durationMs' | 'createdAt'
  > &
    Partial<Pick<StoredAssetVersion, 'stemLabel' | 'parentVersionId'>>
): StoredAssetVersion {
  return {
    stemLabel: null,
    parentVersionId: null,
    origin: 'recorded',
    checksumSha256: version.id.replaceAll('-', '').padEnd(64, '0'),
    storageUrl: `https://cdn.invalid/versions/${version.fileName}`,
    mimeType: 'audio/wav',
    sizeBytes: 48_000_000,
    authorUserId: null,
    ...version,
  };
}

/** v1 and v2 mixes, then v3 master with its Drums and Vocals stems. */
export const LIBRARY_WORK_FIXTURE_VERSIONS = buildWorkVersionStackView({
  work: LIBRARY_WORK_FIXTURE_WORK_REF,
  stack: {
    id: '5a9e3b17-2c4d-4e6f-8a1b-7d9c0e2f4a65',
    masterVersionId: FIXTURE_MASTER_V3_ID,
    masterReleaseId: LIBRARY_WORK_FIXTURE_RELEASE_ID,
    masterMarkedAt: new Date('2026-04-20T00:00:00.000Z'),
  },
  versions: [
    fixtureVersion({
      id: '9d2f4b61-7a3e-4c8d-b1f5-2e6a8c0d4f17',
      versionNumber: 1,
      role: 'mix',
      fileName: 'Take Me Over (Rough Mix).wav',
      durationMs: 214_000,
      createdAt: new Date('2026-03-02T00:00:00.000Z'),
    }),
    fixtureVersion({
      id: FIXTURE_MIX_V2_ID,
      versionNumber: 2,
      role: 'mix',
      fileName: 'Take Me Over (Mix 2).wav',
      durationMs: 212_000,
      createdAt: new Date('2026-03-30T00:00:00.000Z'),
    }),
    fixtureVersion({
      id: FIXTURE_MASTER_V3_ID,
      versionNumber: 3,
      role: 'master',
      fileName: 'Take Me Over (Master).wav',
      durationMs: 212_000,
      createdAt: new Date('2026-04-18T00:00:00.000Z'),
    }),
    fixtureVersion({
      id: 'e1a3c5b7-9d2f-4e6a-8c0b-1f3d5a7c9e42',
      versionNumber: 4,
      role: 'stem',
      stemLabel: 'Drums',
      parentVersionId: FIXTURE_MASTER_V3_ID,
      fileName: 'Take Me Over (Drums).wav',
      durationMs: 212_000,
      createdAt: new Date('2026-04-18T00:00:00.000Z'),
    }),
    fixtureVersion({
      id: '3b5d7f91-4a6c-4e8b-9d1f-6a8c0e2b4d73',
      versionNumber: 5,
      role: 'stem',
      stemLabel: 'Vocals',
      parentVersionId: FIXTURE_MASTER_V3_ID,
      fileName: 'Take Me Over (Vocals).wav',
      durationMs: 212_000,
      createdAt: new Date('2026-04-18T00:00:00.000Z'),
    }),
  ],
  legacy: null,
});
