import { describe, expect, it } from 'vitest';
import {
  buildCanonManifest,
  type KitElementManifest,
  kitManifestSha256,
  serializeKitManifest,
} from './element-manifest';

const v1: KitElementManifest = {
  element: {
    id: '66666666-6666-4666-8666-666666666666',
    kind: 'outfit',
    version: 1,
    name: 'Denim jacket',
    spec: 'Washed indigo, boxy fit',
    refs: [
      {
        url: 'https://blob.example.test/front.png',
        view: 'front',
        sha256: 'a'.repeat(64),
      },
    ],
    campaignEligible: true,
    source: null,
  },
  lockedAt: '2026-12-19T10:00:00.000Z',
  provenance: {
    origin: 'imported',
    originAssetId: null,
    keptShotId: null,
    crop: null,
  },
};

describe('kit element manifest', () => {
  it('serializes canonically so key order never changes the digest', () => {
    const { provenance, ...rest } = v1;
    const reordered: KitElementManifest = { provenance, ...rest };
    expect(serializeKitManifest(reordered)).toBe(serializeKitManifest(v1));
    expect(kitManifestSha256(serializeKitManifest(v1))).toMatch(
      /^[0-9a-f]{64}$/
    );
  });

  it('make-canon appends a new locked version led by the kept crop without touching v1', () => {
    const before = structuredClone(v1);
    const next = buildCanonManifest({
      current: v1,
      keptShotId: '77777777-7777-4777-8777-777777777777',
      keptAssetVersionId: '88888888-8888-4888-8888-888888888888',
      ref: {
        url: 'https://blob.example.test/crop.png',
        view: 'crop',
        sha256: 'b'.repeat(64),
      },
      crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.6 },
      lockedAt: new Date('2026-12-19T12:00:00.000Z'),
    });
    expect(v1).toEqual(before);
    expect(next.element.version).toBe(2);
    expect(next.element.id).toBe(v1.element.id);
    expect(next.element.refs.map(r => r.view)).toEqual(['crop', 'front']);
    expect(next.provenance).toEqual({
      origin: 'canon',
      originAssetId: '88888888-8888-4888-8888-888888888888',
      keptShotId: '77777777-7777-4777-8777-777777777777',
      crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.6 },
    });
  });
});
