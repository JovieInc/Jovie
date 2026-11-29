import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import {
  ARTWORK_MANIFEST,
  resolveAssetToken,
  scanMarketingArtwork,
  scanSource,
} from './no-face-art.mjs';
import { REPO_ROOT, readRepo } from './paths.mjs';

const SMART_LINKS_DEMO =
  'apps/web/app/(marketing)/smart-links/SmartLinksDemo.tsx';
const FACE_COVER = '/img/releases/never-say-a-word.jpg';

function fixtureRepo(manifest, files) {
  const root = mkdtempSync(join(tmpdir(), 'no-face-art-'));
  const put = (rel, text) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  put(ARTWORK_MANIFEST, JSON.stringify(manifest));
  for (const [rel, text] of Object.entries(files)) put(rel, text);
  return root;
}

const asset = (path, extra = {}) => ({
  path,
  face: false,
  subject: 'Abstract cover.',
  reviewedAt: '2026-11-29',
  ...extra,
});

function runFixture(assets, page, extraFiles = {}) {
  const root = fixtureRepo(
    {
      schema: 'jovie.marketing-artwork/v1',
      notArtwork: [{ path: 'apps/web/public/og/', reason: 'OG cards.' }],
      notMarketingSources: [],
      assets,
    },
    {
      'apps/web/public/img/cover.jpg': 'x',
      'apps/web/public/img/face.jpg': 'x',
      'apps/web/public/og/default.png': 'x',
      'apps/web/app/(marketing)/page.tsx': page,
      ...extraFiles,
    }
  );
  try {
    return scanMarketingArtwork(root).failures;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('MKT-D20 no artist-face album art on marketing', () => {
  it('passes on the repo: every marketing artwork is listed and none is face-led', () => {
    const { failures, refs } = scanMarketingArtwork(REPO_ROOT);
    assert.deepEqual(failures, []);
    assert.ok(refs.length > 10, `only ${refs.length} references scanned`);
  });

  it('fails on a seeded break (the face cover back in the smart-links demo) and passes once reverted', () => {
    const source = readRepo(REPO_ROOT, SMART_LINKS_DEMO);
    const seeded = source.replace(
      '/img/releases/tomorrow-sounds.jpg',
      FACE_COVER
    );
    assert.notEqual(seeded, source, 'seed target moved; update this test');
    const broken = scanMarketingArtwork(REPO_ROOT, {
      sources: new Map([[SMART_LINKS_DEMO, seeded]]),
    });
    assert.deepEqual(broken.failures, [
      `face-led:apps/web/public${FACE_COVER} <- ${SMART_LINKS_DEMO}`,
    ]);
    const reverted = scanMarketingArtwork(REPO_ROOT, {
      sources: new Map([[SMART_LINKS_DEMO, source]]),
    });
    assert.deepEqual(reverted.failures, []);
  });

  it('follows imports into data modules and resolves ${CONST} templates', () => {
    const failures = runFixture(
      [
        asset('apps/web/public/img/cover.jpg'),
        asset('apps/web/public/img/face.jpg', { face: true }),
      ],
      "import { ART } from '@/data/art';\nexport const x = ART;",
      {
        'apps/web/data/art.ts':
          "const DIR = '/img';\nexport const ART = [`${DIR}/cover.jpg`, `${DIR}/face.jpg`];",
      }
    );
    assert.deepEqual(failures, [
      'face-led:apps/web/public/img/face.jpg <- apps/web/data/art.ts',
    ]);
  });

  it('fails an unlisted image and never skips an unclassified one', () => {
    assert.deepEqual(runFixture([], "const a = '/img/cover.jpg';"), [
      'unlisted:apps/web/public/img/cover.jpg <- apps/web/app/(marketing)/page.tsx',
    ]);
    const unclassified = runFixture(
      [{ path: 'apps/web/public/img/cover.jpg', subject: 'Cover.' }],
      "const a = '/img/cover.jpg';"
    );
    assert.deepEqual(unclassified, [
      'unclassified:apps/web/public/img/cover.jpg',
    ]);
  });

  it('admits a face only with a full founder exception, and skips non-artwork roots', () => {
    const page =
      "const a = '/img/face.jpg';\nconst og = `${BASE}/og/default.png`;";
    const half = runFixture(
      [
        asset('apps/web/public/img/face.jpg', {
          face: true,
          exception: { reason: 'x' },
        }),
      ],
      page
    );
    assert.ok(half.some(f => /exception needs reason, approvedBy/u.test(f)));
    const full = runFixture(
      [
        asset('apps/web/public/img/face.jpg', {
          face: true,
          exception: {
            reason: 'Approved hero.',
            approvedBy: 'Tim White',
            at: '2026-11-29',
          },
        }),
      ],
      page
    );
    assert.deepEqual(full, []);
  });

  it('fails closed when the walk finds no artwork at all', () => {
    assert.deepEqual(runFixture([], 'export const nothing = 1;'), [
      'scan found no marketing artwork references; the walk is broken, not clean',
    ]);
  });

  it('reads literal and template tokens, and ignores remote or relative names', () => {
    const constants = new Map([['DIR', '/img/releases']]);
    assert.equal(
      resolveAssetToken('${DIR}/a.webp', constants),
      'apps/web/public/img/releases/a.webp'
    );
    assert.equal(
      resolveAssetToken('${BASE_URL}/og/x.png', constants),
      'apps/web/public/og/x.png'
    );
    assert.equal(resolveAssetToken('//cdn.example.com/a.jpg', constants), null);
    assert.equal(resolveAssetToken('default.png', constants), null);
    const { assets } = scanSource(
      'a.tsx',
      "// '/img/commented-out.jpg'\nconst src = '/img/kept.jpg';"
    );
    assert.deepEqual(assets, ['apps/web/public/img/kept.jpg']);
  });
});
