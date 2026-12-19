import { describe, expect, it } from 'vitest';
import fixtureManifest from './cull-v1.fixture.json';
import { cullManifestSchema } from './cull-v1-manifest';

describe('jovie.cull.v1 manifest', () => {
  it('accepts the bounded fixture shape', () => {
    expect(cullManifestSchema.parse(fixtureManifest).photos).toHaveLength(6);
  });

  it('rejects unknown fields and an oversized photo list', () => {
    expect(
      cullManifestSchema.safeParse({
        ...fixtureManifest,
        unexpected: true,
      }).success
    ).toBe(false);
    expect(
      cullManifestSchema.safeParse({
        schema: 'jovie.cull.v1',
        photos: Array(201).fill(fixtureManifest.photos[0]),
      }).success
    ).toBe(false);
  });
});
