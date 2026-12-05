import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Write-layer rules with a scripted transaction: each select/update/insert
 * resolves the next queued result, and every insert records its values. The
 * same rules are enforced again by migration 0186 on real Postgres.
 */
const mocks = vi.hoisted(() => ({
  selects: [] as unknown[][],
  updates: [] as unknown[][],
  inserts: [] as unknown[][],
  insertedValues: [] as Record<string, unknown>[],
  updatedValues: [] as Record<string, unknown>[],
  atomicOptions: [] as unknown[],
  profileAccess: vi.fn(),
}));

/**
 * A settled promise with drizzle's chain methods attached, so `await` on any
 * link of the chain yields the scripted rows in call order.
 */
function chain(resolve: () => unknown[]) {
  const builder = Promise.resolve().then(resolve) as Promise<unknown[]> &
    Record<string, unknown>;
  for (const method of [
    'from',
    'where',
    'innerJoin',
    'orderBy',
    'limit',
    'for',
    'onConflictDoNothing',
    'returning',
  ]) {
    builder[method] = () => builder;
  }
  return builder;
}

const tx = {
  select: () => chain(() => mocks.selects.shift() ?? []),
  update: () => ({
    set: (values: Record<string, unknown>) => {
      mocks.updatedValues.push(values);
      return chain(() => mocks.updates.shift() ?? []);
    },
  }),
  insert: () => ({
    values: (values: Record<string, unknown>) => {
      mocks.insertedValues.push(values);
      return chain(() => mocks.inserts.shift() ?? []);
    },
  }),
};

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: tx }));
vi.mock('@/lib/auth/profile-access', () => ({
  getExactProfileAccess: mocks.profileAccess,
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: async (
    operation: (handle: typeof tx) => Promise<unknown>,
    options: unknown
  ) => {
    mocks.atomicOptions.push(options);
    return operation(tx);
  },
}));

const {
  createAssetVersion,
  listWorkVersions,
  markMaster,
  requireWorkVersionAccess,
} = await import('./version-stacks.server');
const { WorkVersionError } = await import('./version-stacks');

const PROFILE = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const RELEASE = '44444444-4444-4444-8444-444444444444';
const RECORDING = '55555555-5555-4555-8555-555555555555';
const VERSION = '66666666-6666-4666-8666-666666666666';
const SHA = 'b'.repeat(64);
const STACK = {
  id: 'stack-1',
  masterVersionId: null,
  masterReleaseId: null,
  masterMarkedAt: null,
};

function storedRow(overrides: Record<string, unknown> = {}) {
  return {
    id: VERSION,
    versionNumber: 2,
    role: 'mix',
    stemLabel: null,
    parentVersionId: null,
    origin: 'recorded',
    checksumSha256: SHA,
    storageUrl: 'https://blob.test/a.wav',
    fileName: 'a.wav',
    mimeType: 'audio/wav',
    sizeBytes: 2048,
    durationMs: null,
    authorUserId: USER,
    createdAt: new Date('2026-11-29T00:00:00Z'),
    ...overrides,
  };
}

function createInput(overrides: Record<string, unknown> = {}) {
  return {
    profileId: PROFILE,
    actorUserId: USER,
    work: { workType: 'recording' as const, workId: RECORDING },
    role: 'mix' as const,
    origin: 'recorded' as const,
    checksumSha256: SHA,
    storageKey: 'jovie/audio/library/u/a.wav',
    storageUrl: 'https://blob.test/a.wav',
    fileName: 'a.wav',
    mimeType: 'audio/wav',
    sizeBytes: 2048,
    ...overrides,
  };
}

/** Recording work: legacy read, then stack lock, duplicate probe, max. */
function queueRecordingCreate(options: {
  legacyAudio?: string | null;
  duplicate?: unknown;
  latest?: number | null;
  count?: number;
  parent?: unknown;
}) {
  mocks.selects.push([
    {
      audioUrl: options.legacyAudio ?? null,
      previewUrl: null,
      audioFormat: null,
      durationMs: null,
    },
  ]);
  mocks.updates.push([STACK]);
  mocks.selects.push(options.duplicate ? [options.duplicate] : []);
  if (options.parent !== undefined) {
    mocks.selects.push(options.parent ? [options.parent] : []);
  }
  mocks.selects.push([
    { latest: options.latest ?? null, count: options.count ?? 0 },
  ]);
}

function versionInsert() {
  return mocks.insertedValues.find(values => 'versionNumber' in values);
}

beforeEach(() => {
  mocks.selects.length = 0;
  mocks.updates.length = 0;
  mocks.inserts.length = 0;
  mocks.insertedValues.length = 0;
  mocks.updatedValues.length = 0;
  mocks.atomicOptions.length = 0;
  mocks.profileAccess.mockReset();
});

describe('requireWorkVersionAccess', () => {
  it('rejects a user without exact access to the profile', async () => {
    mocks.profileAccess.mockResolvedValueOnce({
      ok: false,
      reason: 'forbidden',
    });
    await expect(
      requireWorkVersionAccess({ userId: USER, profileId: PROFILE })
    ).rejects.toThrow('Unauthorized');
  });
});

describe('createAssetVersion', () => {
  it('appends v1 to a new stack as the authenticated user', async () => {
    queueRecordingCreate({});
    mocks.inserts.push([], [storedRow({ versionNumber: 1 })]);

    const result = await createAssetVersion(createInput());

    expect(result.created).toBe(true);
    expect(versionInsert()).toMatchObject({
      versionNumber: 1,
      checksumSha256: SHA,
      storageKey: 'jovie/audio/library/u/a.wav',
      authorUserId: USER,
      creatorProfileId: PROFILE,
    });
    expect(mocks.atomicOptions[0]).toEqual({
      actorId: USER,
      retry: 'serialization',
    });
  });

  it('numbers the first upload v2 when legacy audio already counts as v1', async () => {
    queueRecordingCreate({ legacyAudio: 'https://blob.test/old.wav' });
    mocks.inserts.push([], [storedRow()]);

    await createAssetVersion(createInput());

    expect(versionInsert()?.versionNumber).toBe(2);
  });

  it('appends after the highest stored version', async () => {
    queueRecordingCreate({
      legacyAudio: 'https://blob.test/old.wav',
      latest: 4,
      count: 4,
    });
    mocks.inserts.push([], [storedRow({ versionNumber: 5 })]);

    await createAssetVersion(createInput());

    expect(versionInsert()?.versionNumber).toBe(5);
  });

  it('returns the existing version for a re-drop of the same bytes', async () => {
    queueRecordingCreate({ duplicate: storedRow({ versionNumber: 3 }) });

    const result = await createAssetVersion(createInput());

    expect(result).toMatchObject({
      created: false,
      version: { versionNumber: 3 },
    });
    expect(versionInsert()).toBeUndefined();
  });

  it('requires a checksum before opening a transaction', async () => {
    await expect(
      createAssetVersion(createInput({ checksumSha256: '' }))
    ).rejects.toThrow();
    await expect(
      createAssetVersion(createInput({ checksumSha256: undefined }))
    ).rejects.toThrow();
    expect(mocks.atomicOptions).toHaveLength(0);
  });

  it('refuses to bind a storage key that another version already holds', async () => {
    queueRecordingCreate({});
    mocks.inserts.push([]);
    const uniqueViolation = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'asset_versions_storage_key_unique',
    });
    const insert = tx.insert;
    let calls = 0;
    tx.insert = () => {
      calls += 1;
      if (calls === 2) throw uniqueViolation;
      return insert();
    };
    try {
      await expect(createAssetVersion(createInput())).rejects.toMatchObject({
        code: 'storage_key_in_use',
      });
    } finally {
      tx.insert = insert;
    }
  });

  it('rejects works the profile does not own', async () => {
    mocks.selects.push([]);
    await expect(createAssetVersion(createInput())).rejects.toMatchObject({
      code: 'work_not_found',
    });
    expect(versionInsert()).toBeUndefined();
  });

  it('attaches stems only to a top-level version of the same stack', async () => {
    queueRecordingCreate({
      parent: { parentVersionId: 'v0', role: 'mix' },
    });
    await expect(
      createAssetVersion(
        createInput({
          role: 'stem',
          stemLabel: 'drums',
          parentVersionId: VERSION,
        })
      )
    ).rejects.toMatchObject({ code: 'parent_invalid' });
    expect(versionInsert()).toBeUndefined();
  });

  it('caps the versions one stack may hold', async () => {
    queueRecordingCreate({ latest: 500, count: 500 });
    await expect(createAssetVersion(createInput())).rejects.toMatchObject({
      code: 'stack_full',
    });
  });
});

describe('markMaster', () => {
  const now = new Date('2026-11-29T00:00:00Z');

  function queueRelease(status: string, releaseDate: Date | null = null) {
    mocks.selects.push([{ id: RELEASE, status, releaseDate }]);
  }

  function markInput(overrides: Record<string, unknown> = {}) {
    return {
      profileId: PROFILE,
      actorUserId: USER,
      workType: 'release' as const,
      workId: RELEASE,
      versionId: VERSION,
      releaseId: RELEASE,
      now,
      ...overrides,
    };
  }

  it('requires an explicit confirm when the release is already out', async () => {
    queueRelease('released');
    mocks.updates.push([STACK]);
    mocks.selects.push([{ parentVersionId: null, role: 'master' }]);

    await expect(markMaster(markInput())).rejects.toMatchObject({
      code: 'confirm_required',
    });
    expect(
      mocks.updatedValues.some(values => 'masterVersionId' in values)
    ).toBe(false);
  });

  it('marks the master with the actor so the database writes the audit row', async () => {
    queueRelease('released');
    mocks.updates.push([STACK], []);
    mocks.selects.push([{ parentVersionId: null, role: 'master' }]);

    const result = await markMaster(markInput({ confirmReleased: true }));

    expect(result).toEqual({
      changed: true,
      versionId: VERSION,
      releaseId: RELEASE,
    });
    expect(mocks.updatedValues.at(-1)).toMatchObject({
      masterVersionId: VERSION,
      masterReleaseId: RELEASE,
      masterMarkedBy: USER,
      masterMarkedAt: now,
    });
    expect(mocks.atomicOptions[0]).toEqual({
      actorId: USER,
      retry: 'serialization',
    });
  });

  it('does not ask to confirm a draft release', async () => {
    queueRelease('draft');
    mocks.updates.push([STACK], []);
    mocks.selects.push([{ parentVersionId: null, role: 'mix' }]);
    await expect(markMaster(markInput())).resolves.toMatchObject({
      changed: true,
    });
  });

  it('is a no-op when that version is already the master for the release', async () => {
    queueRelease('released');
    mocks.updates.push([
      { ...STACK, masterVersionId: VERSION, masterReleaseId: RELEASE },
    ]);
    mocks.selects.push([{ parentVersionId: null, role: 'master' }]);

    await expect(markMaster(markInput())).resolves.toMatchObject({
      changed: false,
    });
    expect(
      mocks.updatedValues.some(values => 'masterVersionId' in values)
    ).toBe(false);
  });

  it('rejects stems and other non-audio roles as master', async () => {
    queueRelease('draft');
    mocks.updates.push([STACK]);
    mocks.selects.push([{ parentVersionId: VERSION, role: 'stem' }]);
    await expect(markMaster(markInput())).rejects.toMatchObject({
      code: 'master_ineligible',
    });
  });

  it('scopes a release work master to that release only', async () => {
    queueRelease('draft');
    await expect(
      markMaster(markInput({ workId: '77777777-7777-4777-8777-777777777777' }))
    ).rejects.toMatchObject({ code: 'release_mismatch' });
  });

  it('requires a recording to sit on the release it is mastered for', async () => {
    queueRelease('draft');
    mocks.selects.push([]);
    await expect(
      markMaster(markInput({ workType: 'recording', workId: RECORDING }))
    ).rejects.toMatchObject({ code: 'release_mismatch' });
  });

  it('rejects a release the profile does not own', async () => {
    mocks.selects.push([]);
    await expect(markMaster(markInput())).rejects.toBeInstanceOf(
      WorkVersionError
    );
  });
});

describe('listWorkVersions', () => {
  it('reads a work with no stack as its legacy implicit v1', async () => {
    mocks.selects.push(
      [{ artworkUrl: 'https://blob.test/cover.jpg' }],
      [
        {
          audioUrl: 'https://blob.test/song.wav',
          previewUrl: null,
          audioFormat: 'audio/wav',
          durationMs: 1000,
        },
      ],
      []
    );

    const view = await listWorkVersions(PROFILE, {
      workType: 'release',
      workId: RELEASE,
    });

    expect(view.source).toBe('legacy');
    expect(view.versions.map(version => version.kind)).toEqual([
      'audio',
      'artwork',
    ]);
    expect(view.versions.every(version => version.implicit)).toBe(true);
  });

  it('fails closed for a work outside the profile', async () => {
    mocks.selects.push([]);
    await expect(
      listWorkVersions(PROFILE, { workType: 'release', workId: RELEASE })
    ).rejects.toMatchObject({ code: 'work_not_found' });
  });
});
