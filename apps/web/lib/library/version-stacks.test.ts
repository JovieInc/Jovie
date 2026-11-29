import { describe, expect, it } from 'vitest';
import {
  buildWorkVersionStackView,
  isMasterEligible,
  isReleaseAlreadyReleased,
  isValidParent,
  kindForRole,
  type LegacyWorkFiles,
  nextVersionNumber,
  type StoredAssetVersion,
  type WorkRef,
} from './version-stacks';
import {
  assetVersionFieldsSchema,
  createVersionFromBlobSchema,
  markMasterInputSchema,
} from './version-stacks-contract';

const WORK: WorkRef = {
  workType: 'release',
  workId: '11111111-1111-4111-8111-111111111111',
};
const SHA = 'a'.repeat(64);

function stored(
  overrides: Partial<StoredAssetVersion> & Pick<StoredAssetVersion, 'id'>
): StoredAssetVersion {
  return {
    versionNumber: 1,
    role: 'mix',
    stemLabel: null,
    parentVersionId: null,
    origin: 'recorded',
    checksumSha256: SHA,
    storageUrl: `https://blob.test/${overrides.id}.wav`,
    fileName: `${overrides.id}.wav`,
    mimeType: 'audio/wav',
    sizeBytes: 1024,
    durationMs: 180_000,
    authorUserId: 'user-1',
    createdAt: new Date('2026-11-01T00:00:00Z'),
    ...overrides,
  };
}

const LEGACY: LegacyWorkFiles = {
  audioUrl: 'https://blob.test/jovie/audio/library/u/abc-song.wav',
  audioFormat: 'audio/wav',
  durationMs: 200_000,
  artworkUrl: 'https://blob.test/artwork/cover.jpg',
};

describe('nextVersionNumber', () => {
  it('starts an empty work at v1', () => {
    expect(nextVersionNumber(null, false)).toBe(1);
  });

  it('counts legacy URL columns as v1, so the first upload is v2', () => {
    expect(nextVersionNumber(null, true)).toBe(2);
  });

  it('always appends after the highest stored version', () => {
    expect(nextVersionNumber(7, false)).toBe(8);
    expect(nextVersionNumber(7, true)).toBe(8);
  });
});

describe('stack membership rules', () => {
  it('lets stems hang only under a top-level, non-stem version', () => {
    expect(isValidParent({ parentVersionId: null, role: 'master' })).toBe(true);
    expect(isValidParent({ parentVersionId: null, role: 'stem' })).toBe(false);
    expect(isValidParent({ parentVersionId: 'v1', role: 'mix' })).toBe(false);
    expect(isValidParent(undefined)).toBe(false);
  });

  it('lets only top-level audio versions be the master', () => {
    expect(isMasterEligible({ parentVersionId: null, role: 'master' })).toBe(
      true
    );
    expect(isMasterEligible({ parentVersionId: null, role: 'edit' })).toBe(
      true
    );
    for (const role of ['stem', 'artwork', 'video', 'document'] as const) {
      expect(isMasterEligible({ parentVersionId: null, role })).toBe(false);
    }
    expect(isMasterEligible({ parentVersionId: 'v1', role: 'mix' })).toBe(
      false
    );
  });

  it('maps roles and mime to a media kind', () => {
    expect(kindForRole('stem', 'audio/wav')).toBe('audio');
    expect(kindForRole('artwork', null)).toBe('artwork');
    expect(kindForRole('other', 'video/mp4')).toBe('video');
    expect(kindForRole('other', 'application/zip')).toBe('document');
  });
});

describe('isReleaseAlreadyReleased', () => {
  const now = new Date('2026-11-29T00:00:00Z');

  it('treats released status or a passed scheduled date as live', () => {
    expect(
      isReleaseAlreadyReleased({ status: 'released', releaseDate: null }, now)
    ).toBe(true);
    expect(
      isReleaseAlreadyReleased(
        { status: 'scheduled', releaseDate: new Date('2026-11-01') },
        now
      )
    ).toBe(true);
  });

  it('does not ask to confirm drafts or future releases', () => {
    expect(
      isReleaseAlreadyReleased({ status: 'draft', releaseDate: null }, now)
    ).toBe(false);
    expect(
      isReleaseAlreadyReleased(
        { status: 'scheduled', releaseDate: new Date('2027-01-01') },
        now
      )
    ).toBe(false);
  });
});

describe('buildWorkVersionStackView', () => {
  it('falls back to legacy URL columns as an implicit v1 when no stack exists', () => {
    const view = buildWorkVersionStackView({
      work: WORK,
      stack: null,
      versions: [],
      legacy: LEGACY,
    });

    expect(view.source).toBe('legacy');
    expect(view.stackId).toBeNull();
    expect(view.versions).toHaveLength(2);
    expect(view.versions.every(version => version.implicit)).toBe(true);
    expect(view.versions.every(version => version.versionNumber === 1)).toBe(
      true
    );
    const audio = view.versions.find(version => version.kind === 'audio');
    expect(audio).toMatchObject({
      fileName: 'abc-song.wav',
      storageUrl: LEGACY.audioUrl,
      checksumSha256: null,
      isDefault: true,
    });
    expect(
      view.versions.find(version => version.kind === 'artwork')
    ).toMatchObject({ storageUrl: LEGACY.artworkUrl, isDefault: true });
  });

  it('is empty when a work has neither a stack nor legacy files', () => {
    const view = buildWorkVersionStackView({
      work: WORK,
      stack: null,
      versions: [],
      legacy: {
        audioUrl: null,
        audioFormat: null,
        durationMs: null,
        artworkUrl: null,
      },
    });
    expect(view.source).toBe('empty');
    expect(view.versions).toEqual([]);
  });

  it('keeps legacy v1 beside stored v2+ and makes the latest the default', () => {
    const view = buildWorkVersionStackView({
      work: WORK,
      stack: {
        id: 'stack-1',
        masterVersionId: null,
        masterReleaseId: null,
        masterMarkedAt: null,
      },
      versions: [stored({ id: 'v2', versionNumber: 2 })],
      legacy: { ...LEGACY, artworkUrl: null },
    });

    expect(view.source).toBe('stack');
    expect(view.versions.map(version => version.id)).toEqual([
      'v2',
      `implicit:audio:${WORK.workId}`,
    ]);
    expect(view.versions[0]?.isDefault).toBe(true);
    expect(view.versions[1]?.isDefault).toBe(false);
  });

  it('drops the implicit v1 once a stored row holds v1', () => {
    const view = buildWorkVersionStackView({
      work: WORK,
      stack: {
        id: 'stack-1',
        masterVersionId: null,
        masterReleaseId: null,
        masterMarkedAt: null,
      },
      versions: [stored({ id: 'v1', versionNumber: 1 })],
      legacy: LEGACY,
    });
    expect(view.versions.some(version => version.implicit)).toBe(false);
  });

  it('groups stems under their parent and never makes a stem the default', () => {
    const view = buildWorkVersionStackView({
      work: WORK,
      stack: {
        id: 'stack-1',
        masterVersionId: 'v1',
        masterReleaseId: WORK.workId,
        masterMarkedAt: new Date('2026-11-02T00:00:00Z'),
      },
      versions: [
        stored({
          id: 'v3',
          versionNumber: 3,
          role: 'stem',
          stemLabel: 'vocals',
          parentVersionId: 'v1',
        }),
        stored({
          id: 'v2',
          versionNumber: 2,
          role: 'stem',
          stemLabel: 'drums',
          parentVersionId: 'v1',
        }),
        stored({ id: 'v1', versionNumber: 1, role: 'master' }),
      ],
      legacy: null,
    });

    expect(view.groups).toHaveLength(1);
    expect(view.groups[0]?.version.id).toBe('v1');
    expect(view.groups[0]?.children.map(child => child.stemLabel)).toEqual([
      'drums',
      'vocals',
    ]);
    expect(view.versions.find(version => version.id === 'v1')).toMatchObject({
      isDefault: true,
      isMaster: true,
    });
    expect(
      view.versions.filter(version => version.isDefault).map(v => v.id)
    ).toEqual(['v1']);
    expect(view.master).toEqual({
      versionId: 'v1',
      releaseId: WORK.workId,
      markedAt: '2026-11-02T00:00:00.000Z',
    });
  });

  it('reports no master once the release scope is gone', () => {
    const view = buildWorkVersionStackView({
      work: WORK,
      stack: {
        id: 'stack-1',
        masterVersionId: 'v1',
        masterReleaseId: null,
        masterMarkedAt: new Date('2026-11-02T00:00:00Z'),
      },
      versions: [stored({ id: 'v1', role: 'master' })],
      legacy: null,
    });
    expect(view.master).toBeNull();
    expect(view.versions[0]?.isMaster).toBe(false);
  });
});

describe('version contracts', () => {
  const base = {
    role: 'mix',
    origin: 'recorded',
    checksumSha256: SHA,
  } as const;

  it('requires a SHA-256 checksum and normalizes its case', () => {
    expect(
      assetVersionFieldsSchema.safeParse({ ...base, checksumSha256: '' })
        .success
    ).toBe(false);
    expect(
      assetVersionFieldsSchema.safeParse({ ...base, checksumSha256: 'abc' })
        .success
    ).toBe(false);
    const { checksumSha256: _omitted, ...withoutChecksum } = base;
    expect(assetVersionFieldsSchema.safeParse(withoutChecksum).success).toBe(
      false
    );
    expect(
      assetVersionFieldsSchema.parse({
        ...base,
        checksumSha256: 'A'.repeat(64),
      }).checksumSha256
    ).toBe(SHA);
  });

  it('requires a label on stems and rejects labels elsewhere', () => {
    expect(
      assetVersionFieldsSchema.safeParse({ ...base, role: 'stem' }).success
    ).toBe(false);
    expect(
      assetVersionFieldsSchema.safeParse({
        ...base,
        role: 'stem',
        stemLabel: 'drums',
      }).success
    ).toBe(true);
    expect(
      assetVersionFieldsSchema.safeParse({ ...base, stemLabel: 'drums' })
        .success
    ).toBe(false);
  });

  it('requires consent for generated audio and a license for references', () => {
    expect(
      assetVersionFieldsSchema.safeParse({ ...base, origin: 'generated' })
        .success
    ).toBe(false);
    expect(
      assetVersionFieldsSchema.safeParse({
        ...base,
        origin: 'generated',
        consentEvidence: { model: 'in-house', voiceConsent: 'signed' },
      }).success
    ).toBe(true);
    expect(
      assetVersionFieldsSchema.safeParse({ ...base, origin: 'reference' })
        .success
    ).toBe(false);
    expect(
      assetVersionFieldsSchema.safeParse({
        ...base,
        origin: 'reference',
        licenseEvidence: {},
      }).success
    ).toBe(false);
  });

  it('accepts only audio roles from the blob route', () => {
    const body = {
      ...base,
      workType: 'release',
      workId: WORK.workId,
      blobUrl: 'https://blob.test/a.wav',
      blobPathname: 'jovie/audio/library/u/a.wav',
      fileName: 'a.wav',
      fileMimeType: 'audio/wav',
    };
    expect(createVersionFromBlobSchema.safeParse(body).success).toBe(true);
    expect(
      createVersionFromBlobSchema.safeParse({ ...body, role: 'artwork' })
        .success
    ).toBe(false);
    expect(
      createVersionFromBlobSchema.safeParse({
        ...body,
        workType: 'youtube_video',
      }).success
    ).toBe(false);
  });

  it('validates mark-master input', () => {
    expect(
      markMasterInputSchema.safeParse({
        workType: 'release',
        workId: WORK.workId,
        versionId: '22222222-2222-4222-8222-222222222222',
        releaseId: WORK.workId,
      }).success
    ).toBe(true);
    expect(
      markMasterInputSchema.safeParse({
        workType: 'release',
        workId: WORK.workId,
        versionId: 'not-a-uuid',
        releaseId: WORK.workId,
      }).success
    ).toBe(false);
  });
});
