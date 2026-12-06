import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { findBannedAsset } from './banned';
import { computeColorWeight, runDeterministicChecks } from './deterministic';
import { lintMarketingAsset } from './lint';
import type { MarketingAssetKind } from './policy';
import { type VisionVerdict, violationsFromVerdict } from './vision-judge';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/ai/sdk', () => ({ gateway: vi.fn(), generateObject: vi.fn() }));

async function solid(
  width: number,
  height: number,
  background: string
): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();
}

const base = (kind: MarketingAssetKind, bytes: Buffer) => ({
  bytes,
  fileName: 'plate.png',
  mimeType: 'image/png',
  kind,
});

const rules = (r: { violations: readonly { rule: string }[] }) =>
  r.violations.map(v => v.rule);

const clear = (note = 'none'): VisionVerdict['identifiableFace'] => ({
  present: false,
  confidence: 0.9,
  note,
});
const cleanVerdict: VisionVerdict = {
  productUiScreenshot: clear(),
  identifiableFace: clear(),
  visibleCables: clear(),
  textOverText: clear(),
};

describe('aspect', () => {
  it('accepts 2.40:1 editorial covers', async () => {
    const r = await runDeterministicChecks(
      base('editorial-cover', await solid(2400, 1000, '#111111'))
    );
    expect(rules(r)).not.toContain('aspect');
  });
  it('rejects 16:9 editorial covers', async () => {
    const r = await runDeterministicChecks(
      base('editorial-cover', await solid(2560, 1440, '#111111'))
    );
    expect(rules(r)).toContain('aspect');
  });
  it('requires square release artwork', async () => {
    const ok = await runDeterministicChecks(
      base('release-artwork', await solid(1500, 1500, '#111111'))
    );
    const bad = await runDeterministicChecks(
      base('release-artwork', await solid(1600, 1500, '#111111'))
    );
    expect(rules(ok)).not.toContain('aspect');
    expect(rules(bad)).toContain('aspect');
  });
});

describe('minimum size', () => {
  it('rejects small release artwork', async () => {
    const r = await runDeterministicChecks(
      base('release-artwork', await solid(1000, 1000, '#111111'))
    );
    expect(rules(r)).toContain('min-size');
  });
  it('accepts a full-size hero plate with any aspect', async () => {
    const r = await runDeterministicChecks(
      base('hero-plate', await solid(2000, 1200, '#111111'))
    );
    expect(r.violations).toEqual([]);
  });
});

describe('file type and decoding', () => {
  it('rejects unsupported MIME types', async () => {
    const r = await runDeterministicChecks({
      ...base('hero-plate', await solid(2000, 1200, '#111111')),
      mimeType: 'image/gif',
    });
    expect(rules(r)).toContain('file-type');
  });
  it('rejects bytes that are not an image', async () => {
    const r = await runDeterministicChecks(
      base('hero-plate', Buffer.from('not an image'))
    );
    expect(rules(r)).toContain('unreadable');
  });
});

describe('banned assets', () => {
  const config = {
    titles: ['Example Title'],
    filenameFragments: ['do-not-ship'],
    sha256: [],
  };
  it('ships with an empty config and bans nothing', () => {
    expect(
      findBannedAsset({ fileName: 'anything.png', sha256: 'a'.repeat(64) })
    ).toBeNull();
  });
  it('matches titles regardless of case and punctuation', () => {
    expect(
      findBannedAsset(
        { fileName: 'x.png', title: 'example  TITLE!', sha256: 'a' },
        config
      )
    ).toMatch(/banned asset list/);
  });
  it('matches the file stem and filename fragments', () => {
    expect(
      findBannedAsset({ fileName: 'Example-Title.jpg', sha256: 'a' }, config)
    ).not.toBeNull();
    expect(
      findBannedAsset({ fileName: 'a_do-not-ship_b.jpg', sha256: 'a' }, config)
    ).toMatch(/fragment/);
  });
  it('matches by content hash', async () => {
    const bytes = await solid(2000, 1200, '#111111');
    const first = await runDeterministicChecks(base('hero-plate', bytes));
    const again = await runDeterministicChecks({
      ...base('hero-plate', bytes),
      bannedAssets: {
        titles: [],
        filenameFragments: [],
        sha256: [first.sha256],
      },
    });
    expect(rules(again)).toContain('banned-asset');
  });
});

describe('colour weight', () => {
  it('passes grayscale', async () => {
    const r = await runDeterministicChecks(
      base('hero-plate', await solid(2000, 1200, '#777777'))
    );
    expect(rules(r)).not.toContain('color-weight');
  });
  it.each(['#11afff', '#8e56f5', '#f52bb5'])(
    'passes brand hue %s',
    async hex => {
      const r = await runDeterministicChecks(
        base('hero-plate', await solid(2000, 1200, hex))
      );
      expect(rules(r)).not.toContain('color-weight');
    }
  );
  it.each(['#8b5a2b', '#c2a878', '#6b7a2f'])(
    'rejects earth tone %s',
    async hex => {
      const r = await runDeterministicChecks(
        base('hero-plate', await solid(2000, 1200, hex))
      );
      expect(rules(r)).toContain('color-weight');
    }
  );
  it('computes shares from raw pixels: 89% on palette fails, 91% passes', () => {
    const px = (n: number, rgb: number[]) =>
      Array.from({ length: n }, () => rgb).flat();
    const mix = (gray: number) =>
      Uint8Array.from([
        ...px(gray, [128, 128, 128]),
        ...px(100 - gray, [139, 90, 43]),
      ]);
    expect(computeColorWeight(mix(91)).onPaletteShare).toBeCloseTo(0.91);
    expect(computeColorWeight(mix(89)).onPaletteShare).toBeLessThan(0.9);
    expect(computeColorWeight(mix(89)).earthShare).toBeCloseTo(0.11);
  });
});

describe('vision verdict rules', () => {
  const flagged = (
    key: keyof VisionVerdict,
    confidence = 0.9
  ): VisionVerdict => ({
    ...cleanVerdict,
    [key]: { present: true, confidence, note: 'seen' },
  });
  it.each([
    ['productUiScreenshot', 'product-ui-screenshot'],
    ['identifiableFace', 'identifiable-face'],
    ['visibleCables', 'visible-cables'],
    ['textOverText', 'text-over-text'],
  ] as const)('blocks %s', (key, rule) => {
    expect(violationsFromVerdict(flagged(key)).map(v => v.rule)).toEqual([
      rule,
    ]);
  });
  it('treats low-confidence flags as advisory', () => {
    expect(violationsFromVerdict(flagged('visibleCables', 0.3))).toEqual([]);
  });
  it('passes a clean verdict', () => {
    expect(violationsFromVerdict(cleanVerdict)).toEqual([]);
  });
});

describe('lintMarketingAsset orchestration', () => {
  it('skips the vision judge when a deterministic rule fails', async () => {
    const judge = vi.fn();
    const r = await lintMarketingAsset({
      ...base('release-artwork', await solid(1000, 1000, '#111111')),
      judge,
    });
    expect(r.ok).toBe(false);
    expect(r.vision).toBe('skipped');
    expect(judge).not.toHaveBeenCalled();
  });
  it('rejects when the judge flags the asset', async () => {
    const r = await lintMarketingAsset({
      ...base('hero-plate', await solid(2000, 1200, '#111111')),
      judge: async () => ({
        ...cleanVerdict,
        productUiScreenshot: {
          present: true,
          confidence: 0.95,
          note: 'dashboard',
        },
      }),
    });
    expect(r.ok).toBe(false);
    expect(rules(r)).toEqual(['product-ui-screenshot']);
    expect(r.vision).toBe('ran');
  });
  it('accepts a clean asset the judge approves', async () => {
    const r = await lintMarketingAsset({
      ...base('hero-plate', await solid(2000, 1200, '#111111')),
      judge: async () => cleanVerdict,
    });
    expect(r.ok).toBe(true);
  });
  it('fails open, flagged unavailable, when the judge errors', async () => {
    const r = await lintMarketingAsset({
      ...base('hero-plate', await solid(2000, 1200, '#111111')),
      judge: async () => {
        throw new Error('gateway down');
      },
    });
    expect(r.ok).toBe(true);
    expect(r.vision).toBe('unavailable');
  });
});
