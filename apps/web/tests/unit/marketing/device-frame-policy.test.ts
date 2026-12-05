import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OFFICIAL_IPHONE_BEZEL } from '@/components/marketing/device/deviceBezels';
import { parseLfsPointer } from '../../../../../scripts/lib/lfs-blobs.mjs';

/**
 * Device policy (founder decision 2026-09-29):
 * - iPhones always use the official latest iPhone Pro bezel from Apple
 *   Design Resources — never CSS-simulated hardware.
 * - The bezel frames native iOS app screens only (license scope); mobile
 *   web renders bezel-free via MobileWebScreen.
 * - Apple guidelines: the bezel is shown as-is (no shadow, tilt, crop).
 */

const WEB_ROOT = process.cwd();
const DEVICE_MODULE = 'components/marketing/device/';
const SCAN_ROOTS = ['app', 'components', 'styles'] as const;
const NON_PRODUCT = /\.(test|spec|stories)\.[jt]sx?$/;
const NON_SOURCE_DIRECTORIES = new Set([
  'node_modules',
  '__generated__',
  '.next',
  '.cache',
  'coverage',
  'dist',
]);

const SIMULATED_HARDWARE =
  /dynamic[-_ ]?island|phone[-_]notch|__notch\b|phone[-_]status[-_]bar|home[-_]indicator|>\s*9:41\s*</i;

function walk(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    if (NON_SOURCE_DIRECTORIES.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx|ts|css)$/.test(name) && !NON_PRODUCT.test(name)) {
      out.push(relative(WEB_ROOT, full));
    }
  }
  return out;
}

const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const productFiles = SCAN_ROOTS.flatMap(root =>
  walk(resolve(WEB_ROOT, root), [])
);

/**
 * The bezel PNG is stored in Git LFS (.gitattributes), so a checkout that did
 * not pull LFS (the CI unit lanes) holds the pointer, not the image. The
 * pointer's oid is the SHA-256 of the exact PNG bytes, so pinning it binds the
 * asset either way; the pixel header is read whenever the PNG is present.
 * When Apple ships a new bezel, update this pin with the asset and geometry in
 * deviceBezels.ts, with LFS pulled so the header check runs.
 */
const PINNED_BEZEL = {
  src: '/device-bezels/iphone-18-pro-black-portrait.png',
  sha256: 'cb7b20a551c4fd63e794e1dd08ab0096816a12e72d38503f36a242550f07264c',
  bytes: 447_742,
  width: 1350,
  height: 2760,
} as const;
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

function readBezelAsset(data: Buffer) {
  const pointer = parseLfsPointer(data);
  if (pointer) {
    return { sha256: pointer.oid, bytes: pointer.objectBytes, size: null };
  }
  if (!data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(
      'bezel asset is neither a PNG nor a Git LFS pointer; run `git lfs pull`'
    );
  }
  return {
    sha256: createHash('sha256').update(data).digest('hex'),
    bytes: data.length,
    size: { width: data.readUInt32BE(16), height: data.readUInt32BE(20) },
  };
}

describe('device frame policy', () => {
  it('scans a non-trivial source set (fail closed)', () => {
    expect(productFiles.length).toBeGreaterThan(500);
  });

  it('draws no simulated iPhone hardware outside the device module', () => {
    const offenders = productFiles
      .filter(file => !file.startsWith(DEVICE_MODULE))
      .filter(file =>
        SIMULATED_HARDWARE.test(
          stripComments(readFileSync(resolve(WEB_ROOT, file), 'utf8'))
        )
      );
    expect(offenders).toEqual([]);
  });

  it('references the official bezel asset only through deviceBezels.ts', () => {
    const offenders = productFiles
      .filter(file => file !== `${DEVICE_MODULE}deviceBezels.ts`)
      .filter(file =>
        readFileSync(resolve(WEB_ROOT, file), 'utf8').includes(
          '/device-bezels/'
        )
      );
    expect(offenders).toEqual([]);
  });

  it('ships the unmodified official bezel with the declared geometry', () => {
    expect({
      src: OFFICIAL_IPHONE_BEZEL.src,
      width: OFFICIAL_IPHONE_BEZEL.width,
      height: OFFICIAL_IPHONE_BEZEL.height,
    }).toEqual({
      src: PINNED_BEZEL.src,
      width: PINNED_BEZEL.width,
      height: PINNED_BEZEL.height,
    });
    const asset = readBezelAsset(
      readFileSync(resolve(WEB_ROOT, `public${OFFICIAL_IPHONE_BEZEL.src}`))
    );
    expect({ sha256: asset.sha256, bytes: asset.bytes }).toEqual({
      sha256: PINNED_BEZEL.sha256,
      bytes: PINNED_BEZEL.bytes,
    });
    if (asset.size) {
      expect(asset.size).toEqual({
        width: PINNED_BEZEL.width,
        height: PINNED_BEZEL.height,
      });
    }
    // iPhone Pro logical screen at @3x.
    expect(OFFICIAL_IPHONE_BEZEL.screen.width / 3).toBe(402);
    expect(OFFICIAL_IPHONE_BEZEL.screen.height / 3).toBe(874);
  });

  it('reads the bezel from an LFS pointer or the PNG, and rejects anything else', () => {
    const pointer = Buffer.from(
      `version https://git-lfs.github.com/spec/v1\noid sha256:${PINNED_BEZEL.sha256}\nsize ${PINNED_BEZEL.bytes}\n`
    );
    expect(readBezelAsset(pointer)).toEqual({
      sha256: PINNED_BEZEL.sha256,
      bytes: PINNED_BEZEL.bytes,
      size: null,
    });
    const png = Buffer.alloc(24);
    PNG_SIGNATURE.copy(png);
    png.writeUInt32BE(1350, 16);
    png.writeUInt32BE(2760, 20);
    expect(readBezelAsset(png).size).toEqual({ width: 1350, height: 2760 });
    expect(() => readBezelAsset(Buffer.from('not a png'))).toThrow(
      /git lfs pull/
    );
  });

  it('keeps the CSS screen opening in sync with the bezel geometry', () => {
    const css = readFileSync(
      resolve(WEB_ROOT, `${DEVICE_MODULE}DeviceScreen.css`),
      'utf8'
    );
    const { width, height, screen } = OFFICIAL_IPHONE_BEZEL;
    const pct = (value: number, of: number) =>
      `${Number(((value / of) * 100).toFixed(4))}%`;
    const opening = css.match(
      /\.official-iphone-frame__screen \{([^}]*)\}/
    )?.[1];
    expect(opening).toContain(`left: ${pct(screen.x, width)}`);
    expect(opening).toContain(`top: ${pct(screen.y, height)}`);
    expect(opening).toContain(`width: ${pct(screen.width, width)}`);
    expect(opening).toContain(`height: ${pct(screen.height, height)}`);
    expect(css).toContain(`aspect-ratio: ${width} / ${height}`);
  });

  it('never decorates the official bezel (Apple marketing guidelines)', () => {
    const css = stripComments(
      readFileSync(
        resolve(WEB_ROOT, `${DEVICE_MODULE}DeviceScreen.css`),
        'utf8'
      )
    );
    expect(css).not.toMatch(
      /box-shadow|filter|transform|rotate|perspective|gradient|animation/
    );
    const component = readFileSync(
      resolve(WEB_ROOT, `${DEVICE_MODULE}DeviceScreen.tsx`),
      'utf8'
    );
    expect(component).toContain("readonly platform: 'ios-native'");
  });
});
