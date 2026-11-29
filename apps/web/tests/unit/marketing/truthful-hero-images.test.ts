import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Hero rasters can't be scanned textually, so each one is classified here by
 * what its pixels show and pinned by sha256. A Git LFS pointer is read for its
 * oid, so the check needs no LFS fetch. Product UI must come from the
 * screenshot catalog (see truthful-product-visuals.test.ts), never from a
 * hand-made picture in public/images/hero.
 */
const root = process.cwd();
const HERO_DIR = join(root, 'public/images/hero');
const RASTER = /\.(?:png|jpe?g|webp|avif|gif)$/i;
const KINDS = new Set(['decorative', 'photo']);

interface HeroImage {
  readonly sha256: string;
  readonly kind: string;
  readonly shows: string;
}

const registry = JSON.parse(
  readFileSync(
    join(root, 'tests/unit/marketing/truthful-visuals/hero-images.json'),
    'utf8'
  )
) as { images: Record<string, HeroImage> };

function contentSha256(bytes: Buffer): string {
  const text = bytes.subarray(0, 200).toString('utf8');
  const oid = /^version https:\/\/git-lfs\S*\noid sha256:([0-9a-f]{64})/.exec(
    text
  );
  return oid ? oid[1] : createHash('sha256').update(bytes).digest('hex');
}

const files = readdirSync(HERO_DIR).filter(name => RASTER.test(name));

describe('hero images are classified by what they show', () => {
  it('classifies every hero raster', () => {
    const missing = files.filter(name => !registry.images[name]);
    expect(
      missing,
      'Look at the image and add it to truthful-visuals/hero-images.json. If it shows product UI, use a screenshot-catalog capture instead.'
    ).toEqual([]);
  });

  it('drops entries whose file is gone', () => {
    const present = new Set(files);
    expect(
      Object.keys(registry.images).filter(name => !present.has(name))
    ).toEqual([]);
  });

  it('pins each classification to the exact pixels it describes', () => {
    const changed = files
      .filter(name => registry.images[name])
      .filter(
        name =>
          contentSha256(readFileSync(join(HERO_DIR, name))) !==
          registry.images[name].sha256
      );
    expect(
      changed,
      'The image changed. Look at the new pixels, then update its sha256 and description.'
    ).toEqual([]);
  });

  it('allows only decorative art and photos, each described', () => {
    for (const [name, image] of Object.entries(registry.images)) {
      expect(KINDS.has(image.kind), `${name}: kind ${image.kind}`).toBe(true);
      expect(image.shows.length, name).toBeGreaterThan(30);
    }
  });

  it('reads an LFS pointer oid without the object', () => {
    const oid = 'a'.repeat(64);
    const pointer = Buffer.from(
      `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize 10\n`
    );
    expect(contentSha256(pointer)).toBe(oid);
    expect(contentSha256(Buffer.from('raw'))).toBe(
      createHash('sha256').update('raw').digest('hex')
    );
  });
});
