import { describe, expect, it } from 'vitest';
import { validateContentRecord } from './kind';
import { MARKETING_MEDIA_KIND } from './marketing-media';
import { getContentKind } from './registry';

const asset = {
  kind: 'hero-plate',
  url: 'https://abc123.public.blob.vercel-storage.com/marketing/hero-plate/x.png',
  alt: 'Abstract matte plate',
  width: 2000,
  height: 1200,
  sha256: 'a'.repeat(64),
  lintedAt: '2026-12-05T00:00:00Z',
};

describe('marketing-media content kind', () => {
  it('is registered with the store', () => {
    expect(getContentKind('marketing-media')).toBe(MARKETING_MEDIA_KIND);
  });
  it('accepts a linted Blob-hosted asset', () => {
    const r = validateContentRecord(MARKETING_MEDIA_KIND, 'plates', {
      schemaVersion: 1,
      slots: { 'home-hero': asset },
    });
    expect(r.ok).toBe(true);
  });
  it('rejects non-Blob URLs and assets with no lint receipt', () => {
    const external = validateContentRecord(MARKETING_MEDIA_KIND, 'plates', {
      schemaVersion: 1,
      slots: { a: { ...asset, url: 'https://example.com/a.png' } },
    });
    const { lintedAt: _omit, ...unlinted } = asset;
    const missing = validateContentRecord(MARKETING_MEDIA_KIND, 'plates', {
      schemaVersion: 1,
      slots: { a: unlinted },
    });
    expect(external.ok).toBe(false);
    expect(missing.ok).toBe(false);
  });
});
