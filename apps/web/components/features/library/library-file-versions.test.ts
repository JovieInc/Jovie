import { describe, expect, it } from 'vitest';
import type {
  WorkVersionStackView,
  WorkVersionView,
} from '@/lib/library/version-stacks';
import { fileVersionRows, workRefForAsset } from './library-file-versions';

const RELEASE_ID = '7f3c2a10-4b6e-4d2a-9c1e-5a8b0d3f6e21';
const RECORDING_ID = '0b6d1c52-8e7a-4f31-a2d9-3c5e7f9a1b04';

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

function stackView(
  groups: WorkVersionStackView['groups'],
  source: WorkVersionStackView['source'] = 'stack'
): WorkVersionStackView {
  return {
    work: { workType: 'release', workId: RELEASE_ID },
    stackId: null,
    source,
    versions: groups.flatMap(group => [group.version, ...group.children]),
    groups,
    master: null,
  };
}

describe('workRefForAsset', () => {
  it('maps a release row to its release id', () => {
    expect(workRefForAsset({ id: RELEASE_ID })).toEqual({
      workType: 'release',
      workId: RELEASE_ID,
    });
    expect(workRefForAsset({ id: RELEASE_ID, itemKind: 'release' })).toEqual({
      workType: 'release',
      workId: RELEASE_ID,
    });
  });

  it('maps an audio row to a recording, preferring the catalog id', () => {
    expect(workRefForAsset({ id: RECORDING_ID, itemKind: 'audio' })).toEqual({
      workType: 'recording',
      workId: RECORDING_ID,
    });
    expect(
      workRefForAsset({
        id: 'track-row',
        itemKind: 'audio',
        source: { provider: 'discography', canonicalId: RECORDING_ID },
      })
    ).toEqual({ workType: 'recording', workId: RECORDING_ID });
  });

  it('returns null for rows without a stack or without a uuid', () => {
    expect(workRefForAsset({ id: 'fixture-release-released' })).toBeNull();
    expect(workRefForAsset({ id: RELEASE_ID, itemKind: 'video' })).toBeNull();
    expect(workRefForAsset({ id: RELEASE_ID, itemKind: 'merch' })).toBeNull();
    expect(
      workRefForAsset({ id: RELEASE_ID, itemKind: 'document' })
    ).toBeNull();
    expect(workRefForAsset({ id: 'merch-1', itemKind: 'audio' })).toBeNull();
  });
});

describe('fileVersionRows', () => {
  it('shows nothing for legacy, empty or missing stacks', () => {
    const implicit = version({
      id: 'implicit:audio:x',
      role: 'master',
      implicit: true,
      isDefault: true,
    });
    expect(
      fileVersionRows(
        stackView([{ version: implicit, children: [] }], 'legacy')
      )
    ).toEqual([]);
    expect(fileVersionRows(stackView([], 'empty'))).toEqual([]);
    expect(fileVersionRows(undefined)).toEqual([]);
    expect(fileVersionRows(null)).toEqual([]);
  });

  it('labels groups newest first with role, marker, duration and stems', () => {
    const master = version({
      id: 'v3',
      versionNumber: 3,
      role: 'master',
      fileName: 'Take Me Over (Master).wav',
      durationMs: 212_000,
      isMaster: true,
      isDefault: true,
    });
    const drums = version({
      id: 'v4',
      versionNumber: 4,
      role: 'stem',
      stemLabel: 'Drums',
      parentVersionId: 'v3',
      fileName: 'drums.wav',
      durationMs: 212_000,
    });
    const unnamed = version({
      id: 'v5',
      versionNumber: 5,
      role: 'stem',
      stemLabel: '  ',
      parentVersionId: 'v3',
      fileName: 'stem.wav',
    });
    const mix = version({ id: 'v2', versionNumber: 2, fileName: 'mix.wav' });
    const rows = fileVersionRows(
      stackView([
        { version: master, children: [drums, unnamed] },
        { version: mix, children: [] },
      ])
    );
    expect(rows).toEqual([
      {
        id: 'v3',
        label: 'v3 · Master',
        fileName: 'Take Me Over (Master).wav',
        marker: 'Master',
        duration: '3:32',
        stems: [
          {
            id: 'v4',
            label: 'Drums',
            fileName: 'drums.wav',
            duration: '3:32',
          },
          { id: 'v5', label: 'Stem', fileName: 'stem.wav', duration: null },
        ],
      },
      {
        id: 'v2',
        label: 'v2 · Mix',
        fileName: 'mix.wav',
        marker: null,
        duration: null,
        stems: [],
      },
    ]);
  });

  it('marks the default version Current when no master is set', () => {
    const [row] = fileVersionRows(
      stackView([
        {
          version: version({ id: 'v2', role: 'acapella', isDefault: true }),
          children: [],
        },
      ])
    );
    expect(row?.marker).toBe('Current');
    expect(row?.label).toBe('v1 · Acapella');
  });
});
