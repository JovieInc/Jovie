import { describe, expect, it } from 'vitest';
import type {
  WorkRef,
  WorkVersionStackView,
  WorkVersionView,
} from '@/lib/library/version-stacks';
import { createVersionFromBlobSchema } from '@/lib/library/version-stacks-contract';
import {
  ADD_VERSION_FALLBACK_ERROR,
  ADD_VERSION_ROLE_OPTIONS,
  addVersionResultFromResponse,
  addVersionResultMessage,
  buildAddVersionPayload,
  defaultStemParentId,
  isAddVersionRole,
  stemParentOptions,
  validateAddVersion,
} from './library-add-version';

const WORK_REF: WorkRef = {
  workType: 'release',
  workId: '7f3c2a10-4b6e-4d2a-9c1e-5a8b0d3f6e21',
};
const MASTER_ID = 'c4e8a2f6-1d3b-4a5c-8e7f-9b0a2c4d6e83';
const MIX_ID = '0b6d1c52-8e7a-4f31-a2d9-3c5e7f9a1b04';
const CHECKSUM = 'A'.repeat(64);

function version(overrides: Partial<WorkVersionView>): WorkVersionView {
  return {
    id: 'v',
    versionNumber: 1,
    role: 'mix',
    kind: 'audio',
    stemLabel: null,
    parentVersionId: null,
    origin: 'recorded',
    fileName: 'mix.wav',
    mimeType: 'audio/wav',
    sizeBytes: 1,
    durationMs: null,
    storageUrl: 'https://cdn.invalid/mix.wav',
    checksumSha256: null,
    authorUserId: null,
    createdAt: null,
    implicit: false,
    isMaster: false,
    isDefault: false,
    ...overrides,
  };
}

function stack(
  groups: WorkVersionStackView['groups'],
  source: WorkVersionStackView['source'] = 'stack'
): WorkVersionStackView {
  return {
    work: WORK_REF,
    stackId: 'stack-1',
    source,
    versions: groups.flatMap(group => [group.version, ...group.children]),
    groups,
    master: null,
  };
}

const MIXED = stack([
  {
    version: version({ id: 'v4', versionNumber: 4, role: 'instrumental' }),
    children: [],
  },
  {
    version: version({ id: MASTER_ID, versionNumber: 3, role: 'master' }),
    children: [
      version({
        id: 'stem',
        versionNumber: 5,
        role: 'stem',
        stemLabel: 'Drums',
        parentVersionId: MASTER_ID,
      }),
    ],
  },
  { version: version({ id: MIX_ID, versionNumber: 2 }), children: [] },
  {
    version: version({
      id: 'implicit:audio:x',
      versionNumber: 1,
      role: 'master',
      implicit: true,
    }),
    children: [],
  },
]);

describe('role options', () => {
  it('lists the six audio roles in picker order with Title Case labels', () => {
    expect(ADD_VERSION_ROLE_OPTIONS.map(option => option.label)).toEqual([
      'Mix',
      'Master',
      'Instrumental',
      'Acapella',
      'Edit',
      'Stem',
    ]);
    expect(isAddVersionRole('stem')).toBe(true);
    expect(isAddVersionRole('artwork')).toBe(false);
    expect(isAddVersionRole('')).toBe(false);
  });
});

describe('stem parents', () => {
  it('offers stored top-level audio versions, never stems or implicit v1', () => {
    expect(stemParentOptions(MIXED)).toEqual([
      { value: 'v4', label: 'v4 · Instrumental' },
      { value: MASTER_ID, label: 'v3 · Master' },
      { value: MIX_ID, label: 'v2 · Mix' },
    ]);
    expect(stemParentOptions(stack([], 'legacy'))).toEqual([]);
    expect(stemParentOptions(undefined)).toEqual([]);
  });

  it('defaults to the current master, then the newest mix, then the newest', () => {
    const marked = stack(
      MIXED.groups.map(group =>
        group.version.id === MIX_ID
          ? { ...group, version: { ...group.version, isMaster: true } }
          : group
      )
    );
    expect(defaultStemParentId(marked)).toBe(MIX_ID);
    expect(defaultStemParentId(MIXED)).toBe(MIX_ID);
    const noMix = stack(MIXED.groups.filter(g => g.version.id !== MIX_ID));
    expect(defaultStemParentId(noMix)).toBe('v4');
    expect(defaultStemParentId(stack([], 'empty'))).toBeNull();
  });
});

describe('validateAddVersion', () => {
  it('passes non-stem roles without a label or parent', () => {
    expect(
      validateAddVersion({ role: 'mix', stemLabel: '', parentVersionId: null })
    ).toEqual({ ok: true });
  });

  it('requires a stem name, a short one, and a parent', () => {
    expect(
      validateAddVersion({
        role: 'stem',
        stemLabel: '  ',
        parentVersionId: MIX_ID,
      })
    ).toEqual({ ok: false, field: 'stemLabel', message: 'Name This Stem' });
    expect(
      validateAddVersion({
        role: 'stem',
        stemLabel: 'x'.repeat(65),
        parentVersionId: MIX_ID,
      })
    ).toMatchObject({ ok: false, field: 'stemLabel' });
    expect(
      validateAddVersion({
        role: 'stem',
        stemLabel: 'Drums',
        parentVersionId: null,
      })
    ).toEqual({
      ok: false,
      field: 'parentVersionId',
      message: 'Choose a Version for This Stem',
    });
    expect(
      validateAddVersion({
        role: 'stem',
        stemLabel: 'Drums',
        parentVersionId: MIX_ID,
      })
    ).toEqual({ ok: true });
  });
});

describe('buildAddVersionPayload', () => {
  const base = {
    workRef: WORK_REF,
    checksumSha256: CHECKSUM,
    durationMs: 212_400.6,
    blobUrl: 'https://blob.invalid/jovie/audio/library/u/a.wav',
    blobPathname: 'jovie/audio/library/u/a.wav',
    fileName: 'a.wav',
    fileMimeType: 'audio/wav',
  };

  it('builds a recorded version the contract accepts', () => {
    const payload = buildAddVersionPayload({
      ...base,
      role: 'mix',
      stemLabel: 'ignored',
      parentVersionId: MIX_ID,
    });
    expect(payload).toEqual({
      workType: 'release',
      workId: WORK_REF.workId,
      role: 'mix',
      stemLabel: null,
      parentVersionId: null,
      origin: 'recorded',
      checksumSha256: 'a'.repeat(64),
      durationMs: 212_401,
      blobUrl: base.blobUrl,
      blobPathname: base.blobPathname,
      fileName: 'a.wav',
      fileMimeType: 'audio/wav',
    });
    expect(createVersionFromBlobSchema.safeParse(payload).success).toBe(true);
  });

  it('keeps a trimmed label and the parent for stems', () => {
    const payload = buildAddVersionPayload({
      ...base,
      durationMs: null,
      role: 'stem',
      stemLabel: '  Drums ',
      parentVersionId: MIX_ID,
    });
    expect(payload).toMatchObject({
      role: 'stem',
      stemLabel: 'Drums',
      parentVersionId: MIX_ID,
      durationMs: null,
    });
    expect(createVersionFromBlobSchema.safeParse(payload).success).toBe(true);
  });

  it('drops a duration that is not a positive number', () => {
    for (const durationMs of [0, -1, Number.NaN]) {
      expect(
        buildAddVersionPayload({
          ...base,
          durationMs,
          role: 'edit',
          stemLabel: '',
          parentVersionId: null,
        }).durationMs
      ).toBeNull();
    }
  });
});

describe('addVersionResultFromResponse', () => {
  it('reads a new version and an identical file', () => {
    expect(
      addVersionResultFromResponse(201, {
        created: true,
        version: { versionNumber: 4 },
      })
    ).toEqual({ kind: 'created', versionNumber: 4 });
    expect(
      addVersionResultFromResponse(200, {
        created: false,
        version: { versionNumber: 3 },
      })
    ).toEqual({ kind: 'duplicate', versionNumber: 3 });
  });

  it('maps conflicts by code and other failures to a quiet message', () => {
    expect(
      addVersionResultFromResponse(409, { code: 'storage_key_in_use' })
    ).toEqual({
      kind: 'error',
      message: 'This Upload Is Already Saved as a Version',
    });
    expect(addVersionResultFromResponse(409, { code: 'stack_full' })).toEqual({
      kind: 'error',
      message: 'This Work Has Reached Its Version Limit',
    });
    expect(addVersionResultFromResponse(409, {})).toEqual({
      kind: 'error',
      message: ADD_VERSION_FALLBACK_ERROR,
    });
    expect(
      addVersionResultFromResponse(400, { error: 'File is too large' })
    ).toEqual({ kind: 'error', message: 'File is too large' });
    expect(addVersionResultFromResponse(500, null)).toEqual({
      kind: 'error',
      message: ADD_VERSION_FALLBACK_ERROR,
    });
    expect(addVersionResultFromResponse(201, { created: true })).toEqual({
      kind: 'error',
      message: ADD_VERSION_FALLBACK_ERROR,
    });
  });
});

describe('addVersionResultMessage', () => {
  it('says where the file landed or why it did not', () => {
    expect(addVersionResultMessage({ kind: 'created', versionNumber: 4 })).toBe(
      'Saved as v4'
    );
    expect(
      addVersionResultMessage({ kind: 'duplicate', versionNumber: 3 })
    ).toBe('Already Saved as v3');
    expect(addVersionResultMessage({ kind: 'error', message: 'Nope' })).toBe(
      'Nope'
    );
  });
});
